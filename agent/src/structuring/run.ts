import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { keccak256, toHex, stringToHex } from "viem";
import { readLatest, confidenceRatio, FEEDS } from "../feeds/pyth.js";
import { buildSystemPrompt, buildExamples, buildUserPrompt } from "./systemPrompt.js";
import {
  marketSpecSchema, validateSpec, toOnChainSpec, marketIdInput, canonicalSpecJson,
  type MarketSpec,
} from "./schema.js";
import { loadAddressBook, signerFor, explorerTx, NETWORK } from "../lib/chain.js";
import { marketFactoryAbi } from "../lib/abis.js";
import { appendActivity, saveSpecDocument } from "../lib/store.js";
import { parseUnits } from "viem";

/**
 * The Market Structuring Agent.
 *
 * Reads a feed, asks Claude to structure a market against it, then refuses to trust the
 * answer: the spec is re-validated against the live feed and the feed allowlist before any
 * transaction is signed. The model proposes; this file decides.
 *
 * Runs as its own process with its own key. It can propose markets and deploy approved
 * ones. It cannot attest an outcome and it cannot provide liquidity — those are other
 * services with other keys.
 */

const MODEL = process.env.WEESH_MODEL ?? "claude-opus-5";
const FEED_LABEL = process.env.WEESH_FEED ?? "pyth:AAPLX/USD";
const DEFAULT_FEE_BPS = Number(process.env.WEESH_FEE_BPS ?? 0);

async function proposeSpec(client: Anthropic, feedLabel: string) {
  const read = await readLatest(feedLabel);
  const confPct = confidenceRatio(read) * 100;

  const examples = buildExamples(read);
  const messages: Anthropic.MessageParam[] = [];
  for (const ex of examples) {
    messages.push({ role: "user", content: ex.user });
    messages.push({ role: "assistant", content: ex.assistant });
  }
  messages.push({ role: "user", content: buildUserPrompt(read, confPct) });

  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    system: buildSystemPrompt(),
    thinking: { type: "adaptive" },
    output_config: {
      effort: "high",
      format: zodOutputFormat(marketSpecSchema),
    },
    messages,
  });

  if (response.stop_reason === "refusal") {
    throw new Error(
      `Model declined to structure this market: ${response.stop_details?.explanation ?? "no explanation given"}`,
    );
  }
  if (!response.parsed_output) {
    throw new Error("Model returned no parseable spec.");
  }

  return { spec: response.parsed_output as MarketSpec, read };
}

async function main() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("ANTHROPIC_API_KEY is not set. The structuring agent needs it to run.");
    process.exitCode = 1;
    return;
  }

  if (!FEEDS[FEED_LABEL]) {
    console.error(`Feed "${FEED_LABEL}" is not allowlisted. Known: ${Object.keys(FEEDS).join(", ")}`);
    process.exitCode = 1;
    return;
  }

  const client = new Anthropic();
  console.log(`\n=== Structuring Agent · ${FEED_LABEL} · ${NETWORK} ===\n`);

  // 1. Propose.
  const { spec: raw, read } = await proposeSpec(client, FEED_LABEL);
  console.log(`feed      $${read.human.toFixed(4)} (conf ${(confidenceRatio(read) * 100).toFixed(4)}%)`);
  console.log(`proposed  ${raw.question}`);
  console.log(`          ${raw.resolution.comparator} ${raw.resolution.threshold} @ ${raw.resolution.resolution_timestamp}`);

  // 2. Re-check against reality. The model does not get the last word.
  const result = validateSpec(raw, read);
  for (const issue of result.issues) {
    console.log(`  [${issue.severity}] ${issue.field}: ${issue.message}`);
  }

  const marketId = keccak256(stringToHex(marketIdInput(result.spec)));

  if (!result.ok) {
    console.log(`\nREFUSED — the spec failed validation and will not be listed.\n`);
    appendActivity({
      id: `${Date.now()}-refused`,
      timestamp: new Date().toISOString(),
      service: "structuring",
      action: "refused",
      marketId,
      question: result.spec.question,
      summary: "Refused to list: the proposed market failed validation against the live feed.",
      flags: result.spec.confidence,
      detail: { issues: result.issues },
    });
    return;
  }

  // 3. Commit the canonical document; its hash goes on-chain.
  const canonical = canonicalSpecJson(result.spec);
  const specHash = keccak256(toHex(canonical));
  const onChain = toOnChainSpec(result.spec, read);

  saveSpecDocument(marketId, {
    marketId,
    specHash,
    network: NETWORK,
    generatedAt: new Date().toISOString(),
    model: MODEL,
    feedReadAtStructuring: {
      price: read.price.toString(),
      expo: read.expo,
      publishTime: read.publishTime,
      human: read.human,
    },
    validation: { issues: result.issues, autoListable: result.autoListable },
    spec: result.spec,
  });

  // 4. Propose on-chain. `human_review_required` decides whether it can go live.
  const { wallet, publicClient, account } = signerFor("structurer");
  const book = loadAddressBook();

  const seedWei = parseUnits(result.spec.liquidity_seed, 18);

  console.log(`\nmarketId  ${marketId}`);
  console.log(`specHash  ${specHash}`);
  console.log(`seed      ${result.spec.liquidity_seed}`);
  console.log(`review    ${result.spec.confidence.human_review_required ? "REQUIRED" : "not required"}`);

  const proposeHash = await wallet.writeContract({
    address: book.contracts.factory,
    abi: marketFactoryAbi,
    functionName: "proposeMarket",
    account,
    chain: wallet.chain,
    args: [
      marketId,
      {
        feedId: onChain.feedId,
        feedLabel: onChain.feedLabel,
        comparator: onChain.comparator,
        threshold: onChain.threshold,
        thresholdExpo: onChain.thresholdExpo,
        resolutionTimestamp: onChain.resolutionTimestamp,
        challengeWindow: onChain.challengeWindow,
        specHash,
      },
      seedWei,
      DEFAULT_FEE_BPS,
      result.spec.confidence.human_review_required,
      result.spec.category,
      result.spec.question,
    ],
  });
  await publicClient.waitForTransactionReceipt({ hash: proposeHash });
  console.log(`\nproposed  ${explorerTx(proposeHash)}`);

  if (result.spec.confidence.human_review_required) {
    console.log(
      `\nHELD FOR REVIEW — this market is on-chain as a proposal but cannot be listed.\n` +
        `A reviewer key must call approveMarket(${marketId}) before deployMarket will succeed.\n`,
    );
    appendActivity({
      id: `${Date.now()}-flagged`,
      timestamp: new Date().toISOString(),
      service: "structuring",
      action: "flagged",
      marketId,
      question: result.spec.question,
      summary: result.spec.rationale,
      flags: result.spec.confidence,
      detail: { issues: result.issues, specHash },
      txHash: proposeHash,
    });
    return;
  }

  // 5. Auto-listable: deploy.
  const deployHash = await wallet.writeContract({
    address: book.contracts.factory,
    abi: marketFactoryAbi,
    functionName: "deployMarket",
    account,
    chain: wallet.chain,
    args: [marketId],
  });
  await publicClient.waitForTransactionReceipt({ hash: deployHash });

  const proposal = (await publicClient.readContract({
    address: book.contracts.factory,
    abi: marketFactoryAbi,
    functionName: "proposalOf",
    args: [marketId],
  })) as { pool: `0x${string}` };

  console.log(`deployed  ${explorerTx(deployHash)}`);
  console.log(`pool      ${proposal.pool}\n`);
  console.log(`Seed capital has been allocated to the liquidity service.`);
  console.log(`Run "npm run liquidity" to have it fund the pool with its own key.\n`);

  appendActivity({
    id: `${Date.now()}-created`,
    timestamp: new Date().toISOString(),
    service: "structuring",
    action: "created",
    marketId,
    question: result.spec.question,
    summary: result.spec.rationale,
    flags: result.spec.confidence,
    detail: { specHash, pool: proposal.pool, seed: result.spec.liquidity_seed },
    txHash: deployHash,
  });
}

main().catch((e) => {
  console.error(`\n${e.message}\n`);
  process.exitCode = 1;
});
