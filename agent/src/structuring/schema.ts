import { z } from "zod";
import { FEEDS, type PriceRead, confidenceRatio } from "../feeds/pyth.js";

/**
 * The market spec contract.
 *
 * The model produces this shape; nothing downstream trusts it. Every field is re-checked
 * here against the feed allowlist and against the live feed itself before a single
 * contract call happens. The model is a proposer, not an authority.
 */

export const COMPARATORS = ["gt", "gte", "lt", "lte"] as const;
export type Comparator = (typeof COMPARATORS)[number];

/** Maps to the on-chain `ResolutionAttestor.Comparator` enum. Order must match. */
export const COMPARATOR_ENUM: Record<Comparator, number> = { gt: 0, gte: 1, lt: 2, lte: 3 };

export const CATEGORIES = ["RWA Equity", "RWA Credit", "Commodity", "Macro"] as const;

/**
 * Words that make a question un-resolvable. A market must be decidable by reading one
 * number, so anything asking about sentiment, significance, or approximation is refused
 * rather than rewritten — rewriting someone's vague question into a precise one silently
 * changes what they were asking.
 */
const VAGUE_TERMS = [
  "significant", "significantly", "approximately", "around", "roughly", "about",
  "soon", "shortly", "near", "likely", "probably", "meaningful", "substantial",
  "strong", "weak", "good", "bad", "better", "worse", "outperform", "underperform",
  "most", "several", "many", "few",
];

export const marketSpecSchema = z.object({
  version: z.literal("weesh.market-spec/1"),

  category: z.enum(CATEGORIES),

  /** A yes/no question a stranger could settle with the feed value alone. */
  question: z.string().min(20).max(160),

  resolution: z.object({
    /** Must be a key of the feed allowlist. Checked again in `validateSpec`. */
    feed_label: z.string(),
    comparator: z.enum(COMPARATORS),
    /** Decimal string in human units, e.g. "320.00". Kept as a string so no float ever
     *  touches a value that decides a payout. */
    threshold: z.string().regex(/^-?\d+(\.\d+)?$/),
    /** ISO 8601 UTC. Exactly one instant. */
    resolution_timestamp: z.string().datetime(),
  }),

  /** Decimal string, in collateral units. */
  liquidity_seed: z.string().regex(/^\d+(\.\d+)?$/),

  challenge_window_seconds: z.number().int().min(300).max(604_800),

  confidence: z.object({
    /** Is the feed deep and frequently published enough to resolve against? */
    feed_liquidity_ok: z.boolean(),
    manipulation_risk: z.enum(["low", "medium", "high"]),
    /** The agent's own call. Note that `validateSpec` can force this to true; it can
     *  never force it to false. */
    human_review_required: z.boolean(),
  }),

  /** Why this market, in plain language. Shown on the agent activity feed. */
  rationale: z.string().min(20).max(600),
});

export type MarketSpec = z.infer<typeof marketSpecSchema>;

export interface ValidationIssue {
  field: string;
  message: string;
  /** `blocking` refuses the market outright. `review` forces human review instead. */
  severity: "blocking" | "review";
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
  /** The spec with any forced corrections applied (currently only human_review_required). */
  spec: MarketSpec;
  /** True if the market may be auto-listed with no human in the loop. */
  autoListable: boolean;
}

/**
 * Minimum horizon between listing and resolution. Too short and nobody can trade it.
 *
 * Overridable only so an end-to-end test can exercise the resolution path without waiting
 * out a real half hour. Production runs leave it alone — a market nobody had time to trade
 * is not a market.
 */
const MIN_HORIZON_SECONDS = Number(process.env.WEESH_MIN_HORIZON_SECONDS ?? 30 * 60);
/** Maximum horizon. Beyond this the threshold rationale goes stale. */
const MAX_HORIZON_SECONDS = 60 * 24 * 3600;
/** Confidence band above which publishers disagree enough to warrant a human. */
const MAX_CONFIDENCE_RATIO = 0.005;
/** A threshold this far from spot is either a typo or a near-certain market. */
const MAX_THRESHOLD_DEVIATION = 0.25;
/** A threshold this close to spot invites a manipulation attempt at the read instant. */
const MIN_THRESHOLD_DEVIATION = 0.001;

/**
 * Re-checks a model-produced spec against reality.
 *
 * This is where the brief's non-negotiables become code: exactly one named feed, exactly
 * one fixed timestamp, and `human_review_required` that actually gates something. The
 * function can only ever make a market *more* restricted than the model asked for.
 */
export function validateSpec(raw: MarketSpec, feedRead: PriceRead, now = new Date()): ValidationResult {
  const issues: ValidationIssue[] = [];
  const spec: MarketSpec = structuredClone(raw);

  // --- Feed must be on the allowlist, and must be the one we actually read -------
  const def = FEEDS[spec.resolution.feed_label];
  if (!def) {
    issues.push({
      field: "resolution.feed_label",
      message: `"${spec.resolution.feed_label}" is not an allowlisted feed. The agent may not invent feeds.`,
      severity: "blocking",
    });
  } else if (def.feedId !== feedRead.feedId) {
    issues.push({
      field: "resolution.feed_label",
      message: "Spec names a different feed than the one that was read. Refusing to cross-resolve.",
      severity: "blocking",
    });
  }

  // --- Exactly one instant, far enough out to be tradable -----------------------
  const resolveAt = new Date(spec.resolution.resolution_timestamp);
  const horizon = (resolveAt.getTime() - now.getTime()) / 1000;
  if (Number.isNaN(resolveAt.getTime())) {
    issues.push({ field: "resolution.resolution_timestamp", message: "Unparseable timestamp.", severity: "blocking" });
  } else if (horizon <= 0) {
    issues.push({
      field: "resolution.resolution_timestamp",
      message: "Resolution timestamp is in the past. A market cannot resolve before it lists.",
      severity: "blocking",
    });
  } else if (horizon < MIN_HORIZON_SECONDS) {
    issues.push({
      field: "resolution.resolution_timestamp",
      message: `Only ${Math.round(horizon / 60)} minutes of trading window; minimum is ${MIN_HORIZON_SECONDS / 60}.`,
      severity: "blocking",
    });
  } else if (horizon > MAX_HORIZON_SECONDS) {
    issues.push({
      field: "resolution.resolution_timestamp",
      message: "Horizon beyond 60 days; the threshold rationale will not hold that long.",
      severity: "review",
    });
  }

  if (def && !def.publishesContinuously) {
    issues.push({
      field: "resolution.resolution_timestamp",
      message: `${def.label} does not publish continuously; the timestamp may land in a closed-market gap.`,
      severity: "review",
    });
  }

  // --- Threshold has to be a real, decidable number near spot -------------------
  const threshold = Number(spec.resolution.threshold);
  if (!Number.isFinite(threshold)) {
    issues.push({ field: "resolution.threshold", message: "Threshold is not a finite number.", severity: "blocking" });
  } else if (feedRead.human > 0) {
    const deviation = Math.abs(threshold - feedRead.human) / feedRead.human;
    if (deviation > MAX_THRESHOLD_DEVIATION) {
      issues.push({
        field: "resolution.threshold",
        message: `Threshold ${threshold} is ${(deviation * 100).toFixed(1)}% from spot ${feedRead.human.toFixed(2)}. Near-certain outcomes make degenerate markets.`,
        severity: "review",
      });
    }
    if (deviation < MIN_THRESHOLD_DEVIATION) {
      issues.push({
        field: "resolution.threshold",
        message: `Threshold sits within ${(MIN_THRESHOLD_DEVIATION * 100).toFixed(2)}% of spot. A coin-flip at the read instant is an invitation to manipulate it.`,
        severity: "review",
      });
    }
  }

  // --- The question must actually be answerable ---------------------------------
  const q = spec.question.toLowerCase();
  const vague = VAGUE_TERMS.filter((t) => new RegExp(`\\b${t}\\b`).test(q));
  if (vague.length > 0) {
    issues.push({
      field: "question",
      message: `Question contains un-resolvable language: ${vague.join(", ")}.`,
      severity: "blocking",
    });
  }
  if (!/\?$/.test(spec.question.trim())) {
    issues.push({ field: "question", message: "Question must be phrased as a question.", severity: "blocking" });
  }

  // --- Feed health --------------------------------------------------------------
  const ratio = confidenceRatio(feedRead);
  if (ratio > MAX_CONFIDENCE_RATIO) {
    issues.push({
      field: "confidence.feed_liquidity_ok",
      message: `Publisher confidence band is ${(ratio * 100).toFixed(3)}% of price, above the ${(MAX_CONFIDENCE_RATIO * 100).toFixed(2)}% bar.`,
      severity: "review",
    });
    spec.confidence.feed_liquidity_ok = false;
  }

  const feedAge = now.getTime() / 1000 - feedRead.publishTime;
  if (feedAge > 300) {
    issues.push({
      field: "confidence.feed_liquidity_ok",
      message: `Feed last published ${Math.round(feedAge)}s ago. Stale at structuring time.`,
      severity: "review",
    });
    spec.confidence.feed_liquidity_ok = false;
  }

  // --- The gate -----------------------------------------------------------------
  // The agent's own flags escalate, and so does anything raised above. Review can be
  // turned on by the validator but never turned off by the model.
  if (!spec.confidence.feed_liquidity_ok) {
    issues.push({
      field: "confidence.human_review_required",
      message: "Feed liquidity flagged; forcing human review.",
      severity: "review",
    });
  }
  if (spec.confidence.manipulation_risk === "high") {
    issues.push({
      field: "confidence.human_review_required",
      message: "Manipulation risk is high; forcing human review.",
      severity: "review",
    });
  }

  const blocking = issues.filter((i) => i.severity === "blocking");
  const needsReview =
    issues.some((i) => i.severity === "review") ||
    raw.confidence.human_review_required ||
    !spec.confidence.feed_liquidity_ok ||
    spec.confidence.manipulation_risk === "high";

  spec.confidence.human_review_required = raw.confidence.human_review_required || needsReview;

  return {
    ok: blocking.length === 0,
    issues,
    spec,
    autoListable: blocking.length === 0 && !spec.confidence.human_review_required,
  };
}

/**
 * Converts a validated spec into the exact integers the attestor stores.
 *
 * The threshold is scaled to the feed's own exponent using string arithmetic, so the value
 * that decides a payout never passes through a float.
 */
export function toOnChainSpec(spec: MarketSpec, feedRead: PriceRead) {
  const def = FEEDS[spec.resolution.feed_label];
  if (!def) throw new Error(`Unknown feed ${spec.resolution.feed_label}`);

  return {
    feedId: def.feedId,
    feedLabel: def.label,
    comparator: COMPARATOR_ENUM[spec.resolution.comparator],
    threshold: decimalToFixed(spec.resolution.threshold, feedRead.expo),
    thresholdExpo: feedRead.expo,
    resolutionTimestamp: BigInt(Math.floor(new Date(spec.resolution.resolution_timestamp).getTime() / 1000)),
    challengeWindow: BigInt(spec.challenge_window_seconds),
  };
}

/**
 * "320.5" at expo -8 becomes 32050000000n. Done on strings to avoid float rounding on a
 * number that decides who gets paid.
 */
export function decimalToFixed(decimal: string, expo: number): bigint {
  const places = -expo;
  if (places < 0) throw new Error(`Unsupported positive exponent ${expo}`);

  const negative = decimal.startsWith("-");
  const body = negative ? decimal.slice(1) : decimal;
  const [whole, frac = ""] = body.split(".");

  const padded = (frac + "0".repeat(places)).slice(0, places);
  const combined = `${whole}${padded}`.replace(/^0+(?=\d)/, "");
  const value = BigInt(combined === "" ? "0" : combined);
  return negative ? -value : value;
}

/** Deterministic market id: same spec in, same id out, so a resubmission is detectable. */
export function marketIdInput(spec: MarketSpec): string {
  return JSON.stringify({
    v: spec.version,
    q: spec.question,
    f: spec.resolution.feed_label,
    c: spec.resolution.comparator,
    t: spec.resolution.threshold,
    ts: spec.resolution.resolution_timestamp,
  });
}

/** The canonical JSON whose hash is committed on-chain as `specHash`. */
export function canonicalSpecJson(spec: MarketSpec): string {
  return JSON.stringify(spec, Object.keys(spec).sort());
}
