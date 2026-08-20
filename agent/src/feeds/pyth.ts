/**
 * Pyth Hermes feed reader.
 *
 * Two rules govern everything here:
 *
 *   1. Feeds are allowlisted, never chosen freely by the model. A structuring agent that
 *      could name any feed id could name one that does not exist, or one whose semantics
 *      it misunderstood. `FEEDS` below is the complete set of things Weesh will resolve
 *      against, and the validator rejects anything outside it.
 *
 *   2. A read used for resolution must be a read *at* the committed timestamp, not "the
 *      latest price near it". `readAt` uses Hermes' historical endpoint so the value is
 *      reproducible by anyone later — which is the whole point of the attestation.
 */

export type FeedSource = "pyth" | "centrifuge" | "chainlink";

export interface FeedDefinition {
  /** Stable key used in specs, e.g. "pyth:AAPLX/USD". */
  label: string;
  source: FeedSource;
  /** 0x-prefixed 32-byte Pyth price feed id. */
  feedId: `0x${string}`;
  displaySymbol: string;
  description: string;
  assetType: string;
  /** Human category the market lands in. */
  category: "RWA Equity" | "RWA Credit" | "Commodity" | "Macro";
  /** True when the feed publishes every day, so a resolution timestamp cannot land in a
   *  market-closed gap. Feeds without this need schedule-aware timestamp selection. */
  publishesContinuously: boolean;
}

/**
 * The allowlist. Adding a feed here is a deliberate act — it is the moment Weesh takes
 * responsibility for being able to resolve against it.
 */
export const FEEDS: Record<string, FeedDefinition> = {
  "pyth:AAPLX/USD": {
    label: "pyth:AAPLX/USD",
    source: "pyth",
    feedId: "0x978e6cc68a119ce066aa830017318563a9ed04ec3a0a6439010fc11296a58675",
    displaySymbol: "AAPLX/USD",
    description: "Apple xStock / US Dollar",
    assetType: "Crypto",
    category: "RWA Equity",
    // xStocks trade continuously, unlike the underlying equity feed.
    publishesContinuously: true,
  },
};

export const HERMES_URL = process.env.PYTH_HERMES_URL ?? "https://hermes.pyth.network";

export interface PriceRead {
  feedId: `0x${string}`;
  label: string;
  /** Raw fixed-point integer, as published. */
  price: bigint;
  /** Confidence interval, same scale as `price`. */
  conf: bigint;
  /** Fixed-point exponent, e.g. -8. */
  expo: number;
  /** Unix seconds the publishers agreed on. */
  publishTime: number;
  /** Convenience decimal rendering; never used for on-chain comparison. */
  human: number;
}

interface HermesParsed {
  id: string;
  price: { price: string; conf: string; expo: number; publish_time: number };
}

function toRead(def: FeedDefinition, p: HermesParsed): PriceRead {
  const price = BigInt(p.price.price);
  const expo = p.price.expo;
  return {
    feedId: def.feedId,
    label: def.label,
    price,
    conf: BigInt(p.price.conf),
    expo,
    publishTime: p.price.publish_time,
    human: Number(price) * 10 ** expo,
  };
}

function feedOrThrow(label: string): FeedDefinition {
  const def = FEEDS[label];
  if (!def) {
    throw new Error(
      `Feed "${label}" is not on the Weesh allowlist. Known feeds: ${Object.keys(FEEDS).join(", ")}`,
    );
  }
  return def;
}

/** Current price. Used by the structuring agent to pick a sane threshold. */
export async function readLatest(label: string): Promise<PriceRead> {
  const def = feedOrThrow(label);
  const url = `${HERMES_URL}/v2/updates/price/latest?ids%5B%5D=${def.feedId.slice(2)}&parsed=true`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Hermes latest failed for ${label}: ${res.status} ${res.statusText}`);
  const body = (await res.json()) as { parsed: HermesParsed[] };
  if (!body.parsed?.length) throw new Error(`Hermes returned no parsed price for ${label}`);
  return toRead(def, body.parsed[0]);
}

/**
 * Price as of a specific instant. This is the resolution read.
 *
 * Hermes returns the last update at or before `unixSeconds`. We check how stale that is
 * and surface it rather than swallowing it, because a resolution read that is minutes old
 * is a fact the challenge window should be able to see.
 */
export async function readAt(
  label: string,
  unixSeconds: number,
): Promise<PriceRead & { stalenessSeconds: number }> {
  const def = feedOrThrow(label);
  const url = `${HERMES_URL}/v2/updates/price/${unixSeconds}?ids%5B%5D=${def.feedId.slice(2)}&parsed=true`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(
      `Hermes historical read failed for ${label} at ${unixSeconds}: ${res.status} ${res.statusText}`,
    );
  }
  const body = (await res.json()) as { parsed: HermesParsed[] };
  if (!body.parsed?.length) {
    throw new Error(`Hermes returned no price for ${label} at ${unixSeconds}`);
  }
  const read = toRead(def, body.parsed[0]);
  return { ...read, stalenessSeconds: unixSeconds - read.publishTime };
}

/**
 * Confidence as a fraction of price. A wide band means publishers disagree, which is
 * exactly when a market should not be auto-listed.
 */
export function confidenceRatio(read: PriceRead): number {
  if (read.price === 0n) return 1;
  return Number(read.conf) / Number(read.price);
}

// Allow `npm run feed` as a quick liveness check against the real feed.
if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}`) {
  const label = process.argv[2] ?? "pyth:AAPLX/USD";
  readLatest(label)
    .then((r) => {
      console.log(`${r.label}`);
      console.log(`  price       $${r.human.toFixed(4)}  (raw ${r.price}, expo ${r.expo})`);
      console.log(`  confidence  ${(confidenceRatio(r) * 100).toFixed(4)}%`);
      console.log(`  published   ${new Date(r.publishTime * 1000).toISOString()}`);
    })
    .catch((e) => {
      console.error(e.message);
      process.exitCode = 1;
    });
}
