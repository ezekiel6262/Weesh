export type MarketStatus =
  | "pending_review"
  | "rejected"
  | "open"
  | "attested"
  | "challenged"
  | "resolved";

export type Outcome = "Unresolved" | "Yes" | "No" | "Invalid";

export interface Attestation {
  feedValue: string;
  feedExpo: number;
  humanValue: number;
  attestedAt: number;
  blockNumber: number;
  outcome: Outcome;
}

export interface Market {
  id: string;
  question: string;
  category: string;
  status: MarketStatus;
  pool: string | null;

  /** 0–100. Derived from pool reserves; the two always sum to 100. */
  yesPct: number;
  noPct: number;

  feedLabel: string;
  comparator: "gt" | "gte" | "lt" | "lte";
  /** Human-readable threshold, already scaled out of fixed point. */
  threshold: string;
  resolutionTimestamp: number;
  challengeWindowSeconds: number;
  specHash: string;

  liquiditySeed: string;
  humanReviewRequired: boolean;
  collateralLocked: string;
  seededShareBps: number;

  attestation: Attestation | null;
  finalized: boolean;
  outcome: Outcome;
  openChallenges: number;
  challengeWindowRemaining: number;

  /** True for the bundled preview rows shown before any deployment exists. */
  isPreview?: boolean;
}

export interface AgentActivityEntry {
  id: string;
  timestamp: string;
  action: "created" | "refused" | "flagged" | "resolved" | "seeded" | "challenged";
  service: "structuring" | "resolution" | "liquidity";
  marketId?: string;
  question?: string;
  summary: string;
  flags?: {
    feed_liquidity_ok: boolean;
    manipulation_risk: string;
    human_review_required: boolean;
  };
  detail?: Record<string, unknown>;
  txHash?: string;
  isPreview?: boolean;
}

export const COMPARATOR_LABEL: Record<Market["comparator"], string> = {
  gt: "greater than",
  gte: "greater than or equal to",
  lt: "less than",
  lte: "less than or equal to",
};

export const COMPARATOR_SYMBOL: Record<Market["comparator"], string> = {
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
};
