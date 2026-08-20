import { keccak256, toHex, stringToHex, parseUnits } from "viem";
import type { PriceRead } from "../feeds/pyth.js";
import {
  validateSpec, toOnChainSpec, marketIdInput, canonicalSpecJson, type MarketSpec,
} from "./schema.js";
import { loadAddressBook, signerFor, explorerTx, NETWORK } from "../lib/chain.js";
import { marketFactoryAbi } from "../lib/abis.js";
import { appendActivity, saveSpecDocument } from "../lib/store.js";

/**
 * Takes a candidate spec from validation through to a listed market.
 *
 * Shared by the live agent and the fixture runner so both go through exactly the same
 * validation, the same hashing, and the same contract calls. A test path that skipped any
 * of those would be testing something other than what ships.
 */

export interface ListResult {
  marketId: `0x${string}`;
  specHash: `0x${string}`;
  refused: boolean;
  heldForReview: boolean;
  pool: `0x${string}` | null;
  issues: ReturnType<typeof validateSpec>["issues"];
}

export async function listMarket(
  raw: MarketSpec,
  read: PriceRead,
  opts: { feeBps?: number; model?: string; log?: (s: string) => void } = {},
): Promise<ListResult> {
  const log = opts.log ?? console.log;

  const result = validateSpec(raw, read);
  for (const issue of result.issues) {
    log(`  [${issue.severity}] ${issue.field}: ${issue.message}`);
  }

  const marketId = keccak256(stringToHex(marketIdInput(result.spec)));

  if (!result.ok) {
    log(`\nREFUSED — the spec failed validation and will not be listed.`);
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
    return { marketId, specHash: "0x", refused: true, heldForReview: false, pool: null, issues: result.issues };
  }

  const canonical = canonicalSpecJson(result.spec);
  const specHash = keccak256(toHex(canonical));
  const onChain = toOnChainSpec(result.spec, read);

  saveSpecDocument(marketId, {
    marketId,
    specHash,
    network: NETWORK,
    generatedAt: new Date().toISOString(),
    model: opts.model ?? "fixture",
    feedReadAtStructuring: {
      price: read.price.toString(),
      expo: read.expo,
      publishTime: read.publishTime,
      human: read.human,
    },
    validation: { issues: result.issues, autoListable: result.autoListable },
    spec: result.spec,
  });

  const { wallet, publicClient, account } = signerFor("structurer");
  const book = loadAddressBook();
  const seedWei = parseUnits(result.spec.liquidity_seed, 18);

  log(`\nmarketId  ${marketId}`);
  log(`specHash  ${specHash}`);
  log(`seed      ${result.spec.liquidity_seed}`);
  log(`review    ${result.spec.confidence.human_review_required ? "REQUIRED" : "not required"}`);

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
      opts.feeBps ?? 0,
      result.spec.confidence.human_review_required,
      result.spec.category,
      result.spec.question,
    ],
  });
  await publicClient.waitForTransactionReceipt({ hash: proposeHash });
  log(`\nproposed  ${explorerTx(proposeHash)}`);

  if (result.spec.confidence.human_review_required) {
    log(
      `\nHELD FOR REVIEW — on-chain as a proposal, but it cannot be listed.\n` +
        `A reviewer key must call approveMarket before deployMarket will succeed.`,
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
    return { marketId, specHash, refused: false, heldForReview: true, pool: null, issues: result.issues };
  }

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

  log(`deployed  ${explorerTx(deployHash)}`);
  log(`pool      ${proposal.pool}`);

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

  return {
    marketId,
    specHash,
    refused: false,
    heldForReview: false,
    pool: proposal.pool,
    issues: result.issues,
  };
}
