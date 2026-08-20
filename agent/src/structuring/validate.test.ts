/**
 * Validation smoke tests.
 *
 * Run with: npx tsx src/structuring/validate.test.ts
 *
 * These cover the layer that does not trust the model. Every case here is a spec a model
 * could plausibly produce, and the assertion is about what the validator does with it.
 */

import { validateSpec, decimalToFixed, type MarketSpec } from "./schema.js";
import type { PriceRead } from "../feeds/pyth.js";

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const NOW = new Date("2026-08-20T00:00:00Z");

const goodRead: PriceRead = {
  feedId: "0x978e6cc68a119ce066aa830017318563a9ed04ec3a0a6439010fc11296a58675",
  label: "pyth:AAPLX/USD",
  price: 31785818564n,
  conf: 2334331n, // ~0.007% of price
  expo: -8,
  publishTime: Math.floor(NOW.getTime() / 1000) - 5,
  human: 317.85818564,
};

function baseSpec(overrides: Partial<MarketSpec> = {}): MarketSpec {
  return {
    version: "weesh.market-spec/1",
    category: "RWA Equity",
    question: "Will AAPLX/USD trade above $324.20 at the settlement timestamp?",
    resolution: {
      feed_label: "pyth:AAPLX/USD",
      comparator: "gt",
      threshold: "324.20",
      resolution_timestamp: new Date(NOW.getTime() + 26 * 3600 * 1000).toISOString(),
    },
    liquidity_seed: "2500",
    challenge_window_seconds: 3600,
    confidence: { feed_liquidity_ok: true, manipulation_risk: "low", human_review_required: false },
    rationale: "A threshold about 2% above spot on a continuously published feed with a narrow confidence band.",
    ...overrides,
  };
}

console.log("\nfixed-point conversion");
check("324.20 at expo -8", decimalToFixed("324.20", -8) === 32420000000n, `got ${decimalToFixed("324.20", -8)}`);
check("no fractional part", decimalToFixed("300", -8) === 30000000000n, `got ${decimalToFixed("300", -8)}`);
check("truncates beyond precision", decimalToFixed("1.123456789", -8) === 112345678n, `got ${decimalToFixed("1.123456789", -8)}`);
check("negative", decimalToFixed("-2.5", -2) === -250n, `got ${decimalToFixed("-2.5", -2)}`);

console.log("\naccepts a sound spec");
{
  const r = validateSpec(baseSpec(), goodRead, NOW);
  check("passes validation", r.ok);
  check("is auto-listable", r.autoListable);
  check("no forced review", !r.spec.confidence.human_review_required);
}

console.log("\nrefuses what cannot resolve");
{
  const r = validateSpec(baseSpec({ resolution: { ...baseSpec().resolution, feed_label: "pyth:MADE-UP/USD" } }), goodRead, NOW);
  check("rejects a feed outside the allowlist", !r.ok);
}
{
  const r = validateSpec(
    baseSpec({ resolution: { ...baseSpec().resolution, resolution_timestamp: new Date(NOW.getTime() - 3600_000).toISOString() } }),
    goodRead, NOW,
  );
  check("rejects a timestamp in the past", !r.ok);
}
{
  const r = validateSpec(
    baseSpec({ resolution: { ...baseSpec().resolution, resolution_timestamp: new Date(NOW.getTime() + 5 * 60_000).toISOString() } }),
    goodRead, NOW,
  );
  check("rejects a window too short to trade", !r.ok);
}
{
  const r = validateSpec(baseSpec({ question: "Will AAPLX rise significantly by Friday?" }), goodRead, NOW);
  check("rejects un-resolvable language", !r.ok);
}
{
  const r = validateSpec(baseSpec({ question: "AAPLX will trade above $324.20 at settlement." }), goodRead, NOW);
  check("rejects a statement that is not a question", !r.ok);
}

console.log("\nforces review rather than refusing");
{
  const wideRead: PriceRead = { ...goodRead, conf: 600_000_000n }; // ~1.9% of price
  const r = validateSpec(baseSpec(), wideRead, NOW);
  check("still structurally valid", r.ok);
  check("but not auto-listable", !r.autoListable);
  check("review forced on", r.spec.confidence.human_review_required);
  check("feed_liquidity_ok flipped to false", !r.spec.confidence.feed_liquidity_ok);
}
{
  const r = validateSpec(
    baseSpec({ confidence: { feed_liquidity_ok: true, manipulation_risk: "high", human_review_required: false } }),
    goodRead, NOW,
  );
  check("high manipulation risk forces review even when the model said no", r.spec.confidence.human_review_required);
  check("and blocks auto-listing", !r.autoListable);
}
{
  const r = validateSpec(baseSpec({ resolution: { ...baseSpec().resolution, threshold: "317.90" } }), goodRead, NOW);
  check("a knife-edge threshold forces review", r.spec.confidence.human_review_required);
}
{
  const r = validateSpec(baseSpec({ resolution: { ...baseSpec().resolution, threshold: "600.00" } }), goodRead, NOW);
  check("a near-certain threshold forces review", r.spec.confidence.human_review_required);
}
{
  const staleRead: PriceRead = { ...goodRead, publishTime: Math.floor(NOW.getTime() / 1000) - 900 };
  const r = validateSpec(baseSpec(), staleRead, NOW);
  check("a stale feed forces review", r.spec.confidence.human_review_required);
}

console.log("\nthe validator can only tighten, never loosen");
{
  const r = validateSpec(
    baseSpec({ confidence: { feed_liquidity_ok: true, manipulation_risk: "low", human_review_required: true } }),
    goodRead, NOW,
  );
  check("a model-set review flag survives a clean validation", r.spec.confidence.human_review_required);
  check("and still blocks auto-listing", !r.autoListable);
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exitCode = failed > 0 ? 1 : 0;
