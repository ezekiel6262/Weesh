import type { Market, AgentActivityEntry } from "./types";

/**
 * Preview rows, shown only when no contracts are deployed on the configured network.
 *
 * Every consumer of these marks them with a visible "Preview data" badge. They exist so
 * the interface can be reviewed before a deployment exists — not to make an empty venue
 * look busy. The moment `active.json` reports a deployment, these stop being used at all.
 */

const hours = (n: number) => Math.floor(Date.now() / 1000) + n * 3600;

export const PREVIEW_MARKETS: Market[] = [
  {
    id: "0xpreview1",
    question: "Will AAPLX/USD trade above $324.20 at the settlement timestamp?",
    category: "RWA Equity",
    status: "open",
    pool: null,
    yesPct: 62,
    noPct: 38,
    feedLabel: "pyth:AAPLX/USD",
    comparator: "gt",
    threshold: "324.20",
    resolutionTimestamp: hours(62),
    challengeWindowSeconds: 3600,
    specHash: "0x" + "0".repeat(64),
    liquiditySeed: "2500",
    humanReviewRequired: false,
    collateralLocked: "2500",
    seededShareBps: 10000,
    attestation: null,
    finalized: false,
    outcome: "Unresolved",
    openChallenges: 0,
    challengeWindowRemaining: 0,
    isPreview: true,
  },
  {
    id: "0xpreview2",
    question: "Will AAPLX/USD trade above $310.00 at the settlement timestamp?",
    category: "RWA Equity",
    status: "resolved",
    pool: null,
    yesPct: 88,
    noPct: 12,
    feedLabel: "pyth:AAPLX/USD",
    comparator: "gt",
    threshold: "310.00",
    resolutionTimestamp: hours(-6),
    challengeWindowSeconds: 3600,
    specHash: "0x" + "0".repeat(64),
    liquiditySeed: "2500",
    humanReviewRequired: false,
    collateralLocked: "4180",
    seededShareBps: 6000,
    attestation: {
      feedValue: "31785818564",
      feedExpo: -8,
      humanValue: 317.85818564,
      attestedAt: hours(-6),
      blockNumber: 0,
      outcome: "Yes",
    },
    finalized: true,
    outcome: "Yes",
    openChallenges: 0,
    challengeWindowRemaining: 0,
    isPreview: true,
  },
  {
    id: "0xpreview3",
    question: "Will AAPLX/USD trade above $318.00 at the settlement timestamp?",
    category: "RWA Equity",
    status: "pending_review",
    pool: null,
    yesPct: 50,
    noPct: 50,
    feedLabel: "pyth:AAPLX/USD",
    comparator: "gt",
    threshold: "318.00",
    resolutionTimestamp: hours(30),
    challengeWindowSeconds: 7200,
    specHash: "0x" + "0".repeat(64),
    liquiditySeed: "1000",
    humanReviewRequired: true,
    collateralLocked: "0",
    seededShareBps: 0,
    attestation: null,
    finalized: false,
    outcome: "Unresolved",
    openChallenges: 0,
    challengeWindowRemaining: 0,
    isPreview: true,
  },
];

export const PREVIEW_ACTIVITY: AgentActivityEntry[] = [
  {
    id: "preview-flagged",
    timestamp: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
    service: "structuring",
    action: "flagged",
    marketId: "0xpreview3",
    question: "Will AAPLX/USD trade above $318.00 at the settlement timestamp?",
    summary:
      "The structure is sound, but the threshold sits within 0.1% of spot. At that distance a single large trade near the read instant could decide the outcome, so this is held for a human rather than listed.",
    flags: { feed_liquidity_ok: true, manipulation_risk: "high", human_review_required: true },
    isPreview: true,
  },
  {
    id: "preview-created",
    timestamp: new Date(Date.now() - 1000 * 60 * 95).toISOString(),
    service: "structuring",
    action: "created",
    marketId: "0xpreview1",
    question: "Will AAPLX/USD trade above $324.20 at the settlement timestamp?",
    summary:
      "AAPLX is trading near $317.86. A $324.20 threshold sits about 2% above spot — far enough not to be a coin flip at the read instant, close enough that a normal move could reach it either way. The xStock feed publishes continuously, so the timestamp cannot land in a closed-market gap.",
    flags: { feed_liquidity_ok: true, manipulation_risk: "low", human_review_required: false },
    isPreview: true,
  },
  {
    id: "preview-refused",
    timestamp: new Date(Date.now() - 1000 * 60 * 140).toISOString(),
    service: "structuring",
    action: "refused",
    question: "Will AAPLX rise significantly this week?",
    summary:
      "Refused. The question cannot be settled by reading one number — 'significantly' has no threshold, and two honest readers would disagree about whether it happened. Rewriting it into a precise question would change what was being asked, so no market was created.",
    flags: { feed_liquidity_ok: true, manipulation_risk: "low", human_review_required: true },
    isPreview: true,
  },
  {
    id: "preview-resolved",
    timestamp: new Date(Date.now() - 1000 * 60 * 60 * 6).toISOString(),
    service: "resolution",
    action: "resolved",
    marketId: "0xpreview2",
    question: "Will AAPLX/USD trade above $310.00 at the settlement timestamp?",
    summary:
      "Read pyth:AAPLX/USD at the committed timestamp and posted the value on-chain. The outcome was derived by the contract from the comparator committed at creation. Nothing paid out until the challenge window closed.",
    flags: { feed_liquidity_ok: true, manipulation_risk: "low", human_review_required: false },
    isPreview: true,
  },
];
