import { ethers } from "hardhat";
import type { Signer } from "ethers";

export const YES = true;
export const NO = false;

export enum Comparator {
  GreaterThan = 0,
  GreaterThanOrEqual = 1,
  LessThan = 2,
  LessThanOrEqual = 3,
}

export enum Outcome {
  Unresolved = 0,
  Yes = 1,
  No = 2,
  Invalid = 3,
}

export enum Status {
  None = 0,
  PendingReview = 1,
  Approved = 2,
  Rejected = 3,
  Deployed = 4,
}

export const ONE = 10n ** 18n;
export const MIN_STAKE = 100n * ONE;

export function specHashOf(label: string) {
  return ethers.keccak256(ethers.toUtf8Bytes(label));
}

/** Deploys the whole stack the way `script/deploy.ts` does, so tests exercise the real wiring. */
export async function deployStack() {
  const [owner, structurer, reviewer, resolver, liquidity, alice, bob] = await ethers.getSigners();

  const collateral = await (await ethers.getContractFactory("MockERC20")).deploy("Test OKB", "tOKB", 18);
  const venue = await (await ethers.getContractFactory("MockExchangeOSVenue")).deploy(await collateral.getAddress());
  const attestor = await (await ethers.getContractFactory("ResolutionAttestor")).deploy(await owner.getAddress());
  const factory = await (await ethers.getContractFactory("MarketFactory")).deploy(
    await venue.getAddress(),
    await attestor.getAddress(),
    await owner.getAddress(),
  );

  // Role wiring. The factory may register specs but never attest; the resolver may attest
  // but never register. That split is the on-chain half of the Section 6 firewall.
  await attestor.setRegistrar(await factory.getAddress(), true);
  await attestor.setResolver(await resolver.getAddress(), true);
  await attestor.setResolver(await owner.getAddress(), false);
  await attestor.setRegistrar(await owner.getAddress(), false);

  await factory.setStructurer(await structurer.getAddress(), true);
  await factory.setReviewer(await reviewer.getAddress(), true);

  // Fund everyone.
  const mint = 1_000_000n * ONE;
  for (const s of [owner, liquidity, alice, bob]) {
    await collateral.mint(await s.getAddress(), mint);
  }

  // Weesh stakes OKB and creates its venue, with the factory as deployer.
  const venueId = ethers.keccak256(ethers.toUtf8Bytes("weesh-outcome-venue"));
  await collateral.connect(owner).approve(await factory.getAddress(), MIN_STAKE);
  await factory.connect(owner).bootstrapVenue(venueId, MIN_STAKE, true);
  await factory.connect(owner).configureVenue(venueId, await owner.getAddress(), await liquidity.getAddress());

  // Treasury parks seed capital in unified margin and lets the factory draw on it.
  const treasuryDeposit = 100_000n * ONE;
  await collateral.connect(owner).approve(await venue.getAddress(), treasuryDeposit);
  await venue.connect(owner).depositMargin(treasuryDeposit);
  await venue.connect(owner).setMarginOperator(await factory.getAddress(), true);

  return { owner, structurer, reviewer, resolver, liquidity, alice, bob, collateral, venue, attestor, factory, venueId };
}

export async function makeSpec(overrides: Partial<{
  feedId: string;
  feedLabel: string;
  comparator: Comparator;
  threshold: bigint;
  thresholdExpo: number;
  resolutionTimestamp: number;
  challengeWindow: number;
  specHash: string;
}> = {}) {
  const now = (await ethers.provider.getBlock("latest"))!.timestamp;
  return {
    feedId: overrides.feedId ?? ethers.keccak256(ethers.toUtf8Bytes("pyth:AAPLx/USD")),
    feedLabel: overrides.feedLabel ?? "pyth:AAPLx/USD",
    comparator: overrides.comparator ?? Comparator.GreaterThan,
    threshold: overrides.threshold ?? 23000000000n, // $230.00 at expo -8
    thresholdExpo: overrides.thresholdExpo ?? -8,
    resolutionTimestamp: overrides.resolutionTimestamp ?? now + 3600,
    challengeWindow: overrides.challengeWindow ?? 1800,
    specHash: overrides.specHash ?? specHashOf("spec-v1"),
  };
}

/** Proposes and deploys a market, then seeds it from the liquidity service's own key. */
export async function createMarket(
  stack: Awaited<ReturnType<typeof deployStack>>,
  opts: {
    marketId?: string;
    seed?: bigint;
    feeBps?: number;
    humanReviewRequired?: boolean;
    spec?: Awaited<ReturnType<typeof makeSpec>>;
    fund?: boolean;
  } = {},
) {
  const marketId = opts.marketId ?? ethers.keccak256(ethers.toUtf8Bytes("market-1"));
  const seed = opts.seed ?? 10_000n * ONE;
  const spec = opts.spec ?? (await makeSpec());

  await stack.factory
    .connect(stack.structurer)
    .proposeMarket(marketId, spec, seed, opts.feeBps ?? 0, opts.humanReviewRequired ?? false, "RWA Equity", "Test question?");

  if (opts.humanReviewRequired) return { marketId, spec, seed, pool: null };

  await stack.factory.connect(stack.structurer).deployMarket(marketId);
  const poolAddr = (await stack.factory.proposalOf(marketId)).pool;
  const pool = await ethers.getContractAt("OutcomePool", poolAddr);

  if (opts.fund !== false) {
    // The liquidity service funds with its own key — the factory never holds the position.
    await stack.collateral.connect(stack.liquidity).approve(poolAddr, seed);
    await pool.connect(stack.liquidity).addFunding(seed);
  }

  return { marketId, spec, seed, pool };
}

/** The invariant that makes "fully collateralized" a fact: held >= owed. */
export async function assertBacked(pool: any, collateral: any) {
  const held = await collateral.balanceOf(await pool.getAddress());
  const owed = (await pool.backing()) + (await pool.feesAccrued());
  if (held < owed) {
    throw new Error(`BACKING BROKEN: held ${held} < owed ${owed}`);
  }
  return { held, owed };
}

export async function approveAnd(collateral: any, signer: Signer, spender: string, amount: bigint) {
  await collateral.connect(signer).approve(spender, amount);
}
