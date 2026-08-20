import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { readLatest, confidenceRatio, FEEDS } from "../feeds/pyth.js";
import { buildSystemPrompt, buildExamples, buildUserPrompt } from "./systemPrompt.js";
import { marketSpecSchema, type MarketSpec } from "./schema.js";
import { listMarket } from "./list.js";
import { NETWORK } from "../lib/chain.js";

/**
 * The Market Structuring Agent.
 *
 * Reads a feed, asks Claude to structure a market against it, then refuses to trust the
 * answer: the spec is re-validated against the live feed and the feed allowlist before any
 * transaction is signed. The model proposes; `listMarket` decides.
 *
 * Runs as its own process with its own key. It can propose markets and deploy approved
 * ones. It cannot attest an outcome and it cannot provide liquidity — those are other
 * services with other keys.
 */

const MODEL = process.env.WEESH_MODEL ?? "claude-opus-5";
const FEED_LABEL = process.env.WEESH_FEED ?? "pyth:AAPLX/USD";
const FEE_BPS = Number(process.env.WEESH_FEE_BPS ?? 0);

async function proposeSpec(client: Anthropic, feedLabel: string) {
  const read = await readLatest(feedLabel);
  const confPct = confidenceRatio(read) * 100;

  const messages: Anthropic.MessageParam[] = [];
  for (const ex of buildExamples(read)) {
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
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error(
      "ANTHROPIC_API_KEY is not set. The structuring agent needs it.\n" +
        "To exercise the on-chain path without a key, use: npm run structure:fixture",
    );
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

  const { spec, read } = await proposeSpec(client, FEED_LABEL);
  console.log(`feed      $${read.human.toFixed(4)} (conf ${(confidenceRatio(read) * 100).toFixed(4)}%)`);
  console.log(`proposed  ${spec.question}`);
  console.log(
    `          ${spec.resolution.comparator} ${spec.resolution.threshold} @ ${spec.resolution.resolution_timestamp}`,
  );

  const result = await listMarket(spec, read, { feeBps: FEE_BPS, model: MODEL });

  if (!result.refused && !result.heldForReview) {
    console.log(`\nSeed capital has been allocated to the liquidity service.`);
    console.log(`Run "npm run liquidity" to have it fund the pool with its own key.\n`);
  } else {
    console.log("");
  }
}

main().catch((e) => {
  console.error(`\n${e.message}\n`);
  process.exitCode = 1;
});
