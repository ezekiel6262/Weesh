import { readLatest, confidenceRatio } from "../feeds/pyth.js";
import { listMarket } from "./list.js";
import type { MarketSpec } from "./schema.js";
import { NETWORK } from "../lib/chain.js";

/**
 * Lists a market from a deterministic spec instead of a model-produced one.
 *
 * This is NOT the agent. It exists so the on-chain path — validation, hashing, the
 * human-review gate, the factory calls — can be exercised end to end without an Anthropic
 * API key, and so a reviewer can reproduce the contract flow deterministically.
 *
 * It runs the real feed read and the real validator, and goes through exactly the same
 * `listMarket` path the agent uses. The only substitution is where the question came from,
 * and the spec document it writes records `model: "fixture"` so a fixture-created market is
 * never mistaken for an agent-created one.
 *
 * Usage:
 *   npm run structure:fixture               # a sound market, lists automatically
 *   npm run structure:fixture -- --review   # a knife-edge market, held for human review
 *   npm run structure:fixture -- --refuse   # an un-resolvable question, refused outright
 *   npm run structure:fixture -- --minutes 35
 */

function buildSpec(mode: "sound" | "review" | "refuse", spot: number, minutes: number): MarketSpec {
  const resolveAt = new Date(Date.now() + minutes * 60_000).toISOString();

  if (mode === "refuse") {
    return {
      version: "weesh.market-spec/1",
      category: "RWA Equity",
      question: "Will AAPLX rise significantly before the settlement timestamp?",
      resolution: {
        feed_label: "pyth:AAPLX/USD",
        comparator: "gt",
        threshold: (spot * 1.02).toFixed(2),
        resolution_timestamp: resolveAt,
      },
      liquidity_seed: "1000",
      challenge_window_seconds: 900,
      confidence: { feed_liquidity_ok: true, manipulation_risk: "low", human_review_required: false },
      rationale:
        "Deliberately vague fixture: 'significantly' has no threshold, so two honest readers would settle it differently. The validator should refuse this outright rather than rewriting it.",
    };
  }

  // A knife-edge threshold sits within a whisker of spot, which the validator escalates to
  // human review because the read instant becomes worth manipulating.
  const threshold = mode === "review" ? spot * 1.0002 : spot * 1.02;

  return {
    version: "weesh.market-spec/1",
    category: "RWA Equity",
    question: `Will AAPLX/USD trade above $${threshold.toFixed(2)} at the settlement timestamp?`,
    resolution: {
      feed_label: "pyth:AAPLX/USD",
      comparator: "gt",
      threshold: threshold.toFixed(2),
      resolution_timestamp: resolveAt,
    },
    liquidity_seed: "2500",
    challenge_window_seconds: 900,
    confidence: {
      feed_liquidity_ok: true,
      manipulation_risk: mode === "review" ? "high" : "low",
      human_review_required: false,
    },
    rationale:
      mode === "review"
        ? "Fixture with a threshold a hair above spot. The structure is fine, but at that distance a single large trade near the read instant could decide the outcome, so this should be held for a human rather than listed."
        : `Fixture market. AAPLX is near $${spot.toFixed(2)}; a threshold about 2% above spot is far enough not to be a coin flip at the read instant, close enough that a normal move could reach it either way.`,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args.includes("--refuse") ? "refuse" : args.includes("--review") ? "review" : "sound";
  const minutesArg = args.indexOf("--minutes");
  const minutes = minutesArg >= 0 ? Number(args[minutesArg + 1]) : 45;

  console.log(`\n=== Structuring (FIXTURE — not the agent) · ${mode} · ${NETWORK} ===\n`);

  const read = await readLatest("pyth:AAPLX/USD");
  console.log(`feed      $${read.human.toFixed(4)} (conf ${(confidenceRatio(read) * 100).toFixed(4)}%)`);

  const spec = buildSpec(mode, read.human, minutes);
  console.log(`proposed  ${spec.question}`);
  console.log(
    `          ${spec.resolution.comparator} ${spec.resolution.threshold} @ ${spec.resolution.resolution_timestamp}\n`,
  );

  const result = await listMarket(spec, read, { model: "fixture" });

  if (result.refused) {
    console.log(`\nRefused, as intended for this fixture.\n`);
  } else if (result.heldForReview) {
    console.log(`\nHeld for review, as intended for this fixture.\n`);
  } else {
    console.log(`\nListed. Run "npm run liquidity" to seed it.\n`);
  }
}

main().catch((e) => {
  console.error(`\n${e.message}\n`);
  process.exitCode = 1;
});
