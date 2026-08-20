import "server-only";
import { createPublicClient, http, formatUnits } from "viem";
import { addressBook, isDeployed, activeChain } from "./config";
import { marketFactoryAbi, resolutionAttestorAbi, outcomePoolAbi, mockExchangeOSVenueAbi } from "./abis";
import { PREVIEW_MARKETS } from "./preview";
import type { Market, Outcome, MarketStatus } from "./types";

/**
 * Server-side market reads.
 *
 * Everything the UI shows about a market comes from the chain: the question, the
 * resolution rule, the odds, the attestation, the challenge state. Nothing is cached in a
 * database that could disagree with the contracts, because a transparency page that reads
 * from a mirror is not a transparency page.
 */

const client = isDeployed
  ? createPublicClient({ chain: activeChain, transport: http() })
  : null;

const COMPARATORS = ["gt", "gte", "lt", "lte"] as const;
const OUTCOMES: Outcome[] = ["Unresolved", "Yes", "No", "Invalid"];

const STATUS = { None: 0, PendingReview: 1, Approved: 2, Rejected: 3, Deployed: 4 } as const;

interface RawProposal {
  marketId: `0x${string}`;
  liquiditySeed: bigint;
  feeBps: number;
  humanReviewRequired: boolean;
  status: number;
  proposer: `0x${string}`;
  proposedAt: bigint;
  pool: `0x${string}`;
  category: string;
  question: string;
}

interface RawSpec {
  feedId: `0x${string}`;
  feedLabel: string;
  comparator: number;
  threshold: bigint;
  thresholdExpo: number;
  resolutionTimestamp: bigint;
  challengeWindow: bigint;
  specHash: `0x${string}`;
}

/** Scales a fixed-point threshold back to a human string without touching a float. */
function fixedToDecimal(value: bigint, expo: number): string {
  const places = -expo;
  if (places <= 0) return value.toString();
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(places + 1, "0");
  const whole = digits.slice(0, digits.length - places);
  const frac = digits.slice(digits.length - places).replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

function deriveStatus(
  proposal: RawProposal,
  finalized: boolean,
  hasAttestation: boolean,
  openChallenges: number,
): MarketStatus {
  if (proposal.status === STATUS.PendingReview) return "pending_review";
  if (proposal.status === STATUS.Rejected) return "rejected";
  if (finalized) return "resolved";
  if (openChallenges > 0) return "challenged";
  if (hasAttestation) return "attested";
  return "open";
}

export async function getMarkets(): Promise<Market[]> {
  if (!client) return PREVIEW_MARKETS;

  const ids = (await client.readContract({
    address: addressBook.contracts.factory as `0x${string}`,
    abi: marketFactoryAbi,
    functionName: "allMarketIds",
  })) as `0x${string}`[];

  const markets = await Promise.all(ids.map((id) => getMarket(id)));
  return markets.filter((m): m is Market => m !== null);
}

export async function getMarket(id: string): Promise<Market | null> {
  if (!client) return PREVIEW_MARKETS.find((m) => m.id === id) ?? null;

  const marketId = id as `0x${string}`;
  const factory = addressBook.contracts.factory as `0x${string}`;
  const attestor = addressBook.contracts.attestor as `0x${string}`;

  const proposal = (await client.readContract({
    address: factory,
    abi: marketFactoryAbi,
    functionName: "proposalOf",
    args: [marketId],
  })) as RawProposal;

  if (proposal.status === STATUS.None) return null;

  const spec = (await client.readContract({
    address: factory,
    abi: marketFactoryAbi,
    functionName: "specOf",
    args: [marketId],
  })) as RawSpec;

  // A market that has not been deployed has no pool and no attestation yet — everything
  // below the proposal layer simply does not exist for it.
  const deployed = proposal.status === STATUS.Deployed;

  let yesPct = 50;
  let noPct = 50;
  let collateralLocked = "0";
  let seededShareBps = 0;

  if (deployed && proposal.pool !== "0x0000000000000000000000000000000000000000") {
    const [yesPrice, locked, seeded] = await Promise.all([
      client.readContract({ address: proposal.pool, abi: outcomePoolAbi, functionName: "yesPrice" }) as Promise<bigint>,
      client.readContract({ address: proposal.pool, abi: outcomePoolAbi, functionName: "totalCollateralLocked" }) as Promise<bigint>,
      client.readContract({ address: proposal.pool, abi: outcomePoolAbi, functionName: "seededShareBps" }) as Promise<bigint>,
    ]);
    yesPct = Math.round(Number(yesPrice) / 1e16);
    noPct = 100 - yesPct;
    collateralLocked = formatUnits(locked, 18);
    seededShareBps = Number(seeded);
  }

  let attestationOut: Market["attestation"] = null;
  let finalized = false;
  let outcome: Outcome = "Unresolved";
  let openChallenges = 0;
  let challengeWindowRemaining = 0;

  if (deployed) {
    const [att, final, open, remaining] = await Promise.all([
      client.readContract({ address: attestor, abi: resolutionAttestorAbi, functionName: "attestationOf", args: [marketId] }) as Promise<{
        feedValue: bigint; feedExpo: number; attestedAt: bigint; blockNumber: bigint; outcome: number; exists: boolean;
      }>,
      client.readContract({ address: attestor, abi: resolutionAttestorAbi, functionName: "finalOutcome", args: [marketId] }) as Promise<[boolean, number]>,
      client.readContract({ address: attestor, abi: resolutionAttestorAbi, functionName: "openChallengeCount", args: [marketId] }) as Promise<bigint>,
      client.readContract({ address: attestor, abi: resolutionAttestorAbi, functionName: "challengeWindowRemaining", args: [marketId] }) as Promise<bigint>,
    ]);

    finalized = final[0];
    outcome = OUTCOMES[final[1]] ?? "Unresolved";
    openChallenges = Number(open);
    challengeWindowRemaining = Number(remaining);

    if (att.exists) {
      attestationOut = {
        feedValue: att.feedValue.toString(),
        feedExpo: att.feedExpo,
        humanValue: Number(fixedToDecimal(att.feedValue, att.feedExpo)),
        attestedAt: Number(att.attestedAt),
        blockNumber: Number(att.blockNumber),
        outcome: OUTCOMES[att.outcome] ?? "Unresolved",
      };
    }
  }

  return {
    id: marketId,
    question: proposal.question,
    category: proposal.category,
    status: deriveStatus(proposal, finalized, attestationOut !== null, openChallenges),
    pool: deployed ? proposal.pool : null,
    yesPct,
    noPct,
    feedLabel: spec.feedLabel,
    comparator: COMPARATORS[spec.comparator] ?? "gt",
    threshold: fixedToDecimal(spec.threshold, spec.thresholdExpo),
    resolutionTimestamp: Number(spec.resolutionTimestamp),
    challengeWindowSeconds: Number(spec.challengeWindow),
    specHash: spec.specHash,
    liquiditySeed: formatUnits(proposal.liquiditySeed, 18),
    humanReviewRequired: proposal.humanReviewRequired,
    collateralLocked,
    seededShareBps,
    attestation: attestationOut,
    finalized,
    outcome,
    openChallenges,
    challengeWindowRemaining,
  };
}

/** Shared unified-margin position — the capital-efficiency numbers on /liquidity. */
export async function getMarginPosition(): Promise<{ available: string; allocated: string } | null> {
  if (!client || !addressBook.roles.treasury) return null;

  const venue = addressBook.contracts.venue as `0x${string}`;
  const treasury = addressBook.roles.treasury as `0x${string}`;

  const [available, allocated] = await Promise.all([
    client.readContract({ address: venue, abi: mockExchangeOSVenueAbi, functionName: "availableMargin", args: [treasury] }) as Promise<bigint>,
    client.readContract({ address: venue, abi: mockExchangeOSVenueAbi, functionName: "totalAllocatedMargin", args: [treasury] }) as Promise<bigint>,
  ]);

  return { available: formatUnits(available, 18), allocated: formatUnits(allocated, 18) };
}

export async function getPendingReviewCount(): Promise<number> {
  if (!client) return PREVIEW_MARKETS.filter((m) => m.status === "pending_review").length;
  const ids = (await client.readContract({
    address: addressBook.contracts.factory as `0x${string}`,
    abi: marketFactoryAbi,
    functionName: "pendingReviewIds",
  })) as `0x${string}`[];
  return ids.length;
}
