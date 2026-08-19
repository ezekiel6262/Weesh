import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import {
  deployStack, createMarket, makeSpec, specHashOf, approveAnd,
  ONE, YES, Outcome, Status, Comparator,
} from "./helpers";

describe("human_review_required - the gate is real", () => {
  it("blocks deployment of a flagged market until a reviewer clears it", async () => {
    const stack = await deployStack();
    const marketId = ethers.keccak256(ethers.toUtf8Bytes("flagged"));
    const spec = await makeSpec();

    await stack.factory
      .connect(stack.structurer)
      .proposeMarket(marketId, spec, 1_000n * ONE, 0, true, "Macro", "Ambiguous question?");

    expect((await stack.factory.proposalOf(marketId)).status).to.equal(Status.PendingReview);

    // No amount of retrying gets this listed. The chain refuses.
    await expect(stack.factory.connect(stack.structurer).deployMarket(marketId))
      .to.be.revertedWithCustomError(stack.factory, "AwaitingHumanReview");

    expect(await stack.factory.pendingReviewIds()).to.deep.equal([marketId]);

    await stack.factory.connect(stack.reviewer).approveMarket(marketId);
    await stack.factory.connect(stack.structurer).deployMarket(marketId);

    expect((await stack.factory.proposalOf(marketId)).status).to.equal(Status.Deployed);
    expect(await stack.factory.pendingReviewIds()).to.deep.equal([]);
  });

  it("keeps a rejected market permanently undeployable, with the reason on record", async () => {
    const stack = await deployStack();
    const marketId = ethers.keccak256(ethers.toUtf8Bytes("rejected"));
    const spec = await makeSpec();

    await stack.factory
      .connect(stack.structurer)
      .proposeMarket(marketId, spec, 1_000n * ONE, 0, true, "Macro", "Bad question?");

    await stack.factory.connect(stack.reviewer).rejectMarket(marketId, "threshold is ambiguous at settlement");

    await expect(stack.factory.connect(stack.structurer).deployMarket(marketId))
      .to.be.revertedWithCustomError(stack.factory, "NotApproved");

    expect(await stack.factory.rejectionReason(marketId)).to.equal("threshold is ambiguous at settlement");
  });

  it("does not let the structuring agent review its own flagged market", async () => {
    const stack = await deployStack();
    const marketId = ethers.keccak256(ethers.toUtf8Bytes("self-approve"));
    const spec = await makeSpec();

    await stack.factory
      .connect(stack.structurer)
      .proposeMarket(marketId, spec, 1_000n * ONE, 0, true, "Macro", "Q?");

    await expect(stack.factory.connect(stack.structurer).approveMarket(marketId))
      .to.be.revertedWithCustomError(stack.factory, "NotReviewer");
  });
});

describe("ResolutionAttestor - one feed, one timestamp, one rule", () => {
  it("refuses to read the feed before the committed timestamp", async () => {
    const stack = await deployStack();
    const spec = await makeSpec();
    const { marketId } = await createMarket(stack, { spec });

    await expect(stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -8, spec.specHash))
      .to.be.revertedWithCustomError(stack.attestor, "TooEarlyToRead");
  });

  it("refuses to resolve against a spec that differs from the committed one", async () => {
    const stack = await deployStack();
    const spec = await makeSpec();
    const { marketId } = await createMarket(stack, { spec });

    await time.increaseTo(spec.resolutionTimestamp);
    await expect(
      stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -8, specHashOf("spec-v2-edited")),
    ).to.be.revertedWithCustomError(stack.attestor, "SpecMismatch");
  });

  it("derives the outcome from the committed comparator, not from the agent", async () => {
    const stack = await deployStack();
    // "settles BELOW $230" - a feed print of $240 must therefore resolve NO.
    const spec = await makeSpec({ comparator: Comparator.LessThan });
    const { marketId } = await createMarket(stack, { spec });

    await time.increaseTo(spec.resolutionTimestamp);
    await stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -8, spec.specHash);

    expect((await stack.attestor.attestationOf(marketId)).outcome).to.equal(Outcome.No);
  });

  it("normalises feed exponents so a precision change cannot flip an outcome", async () => {
    const stack = await deployStack();
    const spec = await makeSpec({ threshold: 23000000000n, thresholdExpo: -8 });
    const { marketId } = await createMarket(stack, { spec });

    await time.increaseTo(spec.resolutionTimestamp);
    // Same $240.00, expressed at expo -6 instead of -8.
    await stack.attestor.connect(stack.resolver).attest(marketId, 240000000n, -6, spec.specHash);

    expect((await stack.attestor.attestationOf(marketId)).outcome).to.equal(Outcome.Yes);
  });

  it("will not attest the same market twice", async () => {
    const stack = await deployStack();
    const spec = await makeSpec();
    const { marketId } = await createMarket(stack, { spec });

    await time.increaseTo(spec.resolutionTimestamp);
    await stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -8, spec.specHash);
    await expect(stack.attestor.connect(stack.resolver).attest(marketId, 1n, -8, spec.specHash))
      .to.be.revertedWithCustomError(stack.attestor, "AlreadyAttested");
  });
});

describe("Challenge window", () => {
  it("blocks finalization while a challenge is open, and therefore blocks payout", async () => {
    const stack = await deployStack();
    const spec = await makeSpec();
    const { marketId, pool } = await createMarket(stack, { spec });

    await approveAnd(stack.collateral, stack.alice, await pool!.getAddress(), 1_000n * ONE);
    await pool!.connect(stack.alice).buy(1_000n * ONE, YES, 0);

    await time.increaseTo(spec.resolutionTimestamp);
    await stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -8, spec.specHash);

    const bond = await stack.attestor.challengeBond();
    await stack.attestor.connect(stack.bob).challenge(marketId, "feed was stale at the read", { value: bond });

    await time.increase(spec.challengeWindow + 1);

    await expect(stack.attestor.finalize(marketId))
      .to.be.revertedWithCustomError(stack.attestor, "OpenChallengesRemain");
    await expect(pool!.connect(stack.alice).redeem())
      .to.be.revertedWithCustomError(pool!, "MarketNotResolved");
  });

  it("voids the attestation when a challenge is upheld, and refunds the bond", async () => {
    const stack = await deployStack();
    const spec = await makeSpec();
    const { marketId } = await createMarket(stack, { spec });

    await time.increaseTo(spec.resolutionTimestamp);
    await stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -8, spec.specHash);

    const bond = await stack.attestor.challengeBond();
    const before = await ethers.provider.getBalance(await stack.bob.getAddress());
    await stack.attestor.connect(stack.bob).challenge(marketId, "wrong feed", { value: bond });
    await stack.attestor.connect(stack.owner).adjudicate(marketId, 0, true);

    // Attestation is gone; the market goes back to needing a fresh read.
    expect((await stack.attestor.attestationOf(marketId)).exists).to.equal(false);
    const after = await ethers.provider.getBalance(await stack.bob.getAddress());
    expect(after).to.be.greaterThan(before - bond * 2n);
  });

  it("lets anyone finalize once the window closes unchallenged", async () => {
    const stack = await deployStack();
    const spec = await makeSpec();
    const { marketId } = await createMarket(stack, { spec });

    await time.increaseTo(spec.resolutionTimestamp);
    await stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -8, spec.specHash);
    await time.increase(spec.challengeWindow + 1);

    // Not the resolver, not the owner - payouts never wait on Weesh choosing to act.
    await stack.attestor.connect(stack.bob).finalize(marketId);
    expect((await stack.attestor.finalOutcome(marketId))[0]).to.equal(true);
  });

  it("refuses a challenge raised after the window has closed", async () => {
    const stack = await deployStack();
    const spec = await makeSpec();
    const { marketId } = await createMarket(stack, { spec });

    await time.increaseTo(spec.resolutionTimestamp);
    await stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -8, spec.specHash);
    await time.increase(spec.challengeWindow + 1);

    const bond = await stack.attestor.challengeBond();
    await expect(stack.attestor.connect(stack.bob).challenge(marketId, "too late", { value: bond }))
      .to.be.revertedWithCustomError(stack.attestor, "ChallengeWindowClosed");
  });
});

describe("Section 6 firewall - resolution and market-making cannot be the same actor", () => {
  it("does not let the factory attest an outcome", async () => {
    const stack = await deployStack();
    expect(await stack.attestor.isRegistrar(await stack.factory.getAddress())).to.equal(true);
    expect(await stack.attestor.isResolver(await stack.factory.getAddress())).to.equal(false);
  });

  it("does not let the resolver register a market spec", async () => {
    const stack = await deployStack();
    const spec = await makeSpec();
    await expect(
      stack.attestor.connect(stack.resolver).registerMarket(ethers.keccak256(ethers.toUtf8Bytes("x")), spec),
    ).to.be.revertedWithCustomError(stack.attestor, "NotRegistrar");
  });

  it("keeps the seeded position with the liquidity service, never with the factory", async () => {
    const stack = await deployStack();
    const { pool, seed } = await createMarket(stack);

    expect(await pool!.lpShares(await stack.liquidity.getAddress())).to.equal(seed);
    expect(await pool!.lpShares(await stack.factory.getAddress())).to.equal(0n);
  });
});

describe("Exchange OS unified margin - capital actually recycles", () => {
  it("draws each seed from one shared balance rather than siloing per market", async () => {
    const stack = await deployStack();
    const treasury = await stack.owner.getAddress();

    const before = await stack.venue.availableMargin(treasury);

    const seed = 5_000n * ONE;
    await createMarket(stack, { marketId: ethers.keccak256(ethers.toUtf8Bytes("m1")), seed });
    await createMarket(stack, { marketId: ethers.keccak256(ethers.toUtf8Bytes("m2")), seed });

    // Both markets came out of the same pot.
    expect(await stack.venue.availableMargin(treasury)).to.equal(before - seed * 2n);
    expect(await stack.venue.totalAllocatedMargin(treasury)).to.equal(seed * 2n);
  });

  it("frees capital for the next market when a position is unwound", async () => {
    const stack = await deployStack();
    const treasury = await stack.owner.getAddress();
    const marketId = ethers.keccak256(ethers.toUtf8Bytes("recycle"));
    const seed = 5_000n * ONE;

    const { pool } = await createMarket(stack, { marketId, seed });
    const afterSeed = await stack.venue.availableMargin(treasury);

    // Liquidity service exits and returns the capital to the shared account.
    const lp = await pool!.lpShares(await stack.liquidity.getAddress());
    await pool!.connect(stack.liquidity).removeFunding(lp);
    const returned = await stack.collateral.balanceOf(await stack.liquidity.getAddress());

    await stack.collateral.connect(stack.liquidity).approve(await stack.venue.getAddress(), seed);
    await stack.venue.connect(stack.owner).returnMargin(treasury, marketId, await stack.liquidity.getAddress(), seed);

    expect(await stack.venue.availableMargin(treasury)).to.equal(afterSeed + seed);
    expect(await stack.venue.totalAllocatedMargin(treasury)).to.equal(0n);
    expect(returned).to.be.greaterThan(0n);
  });

  it("refuses to create a venue without stake, per the whitepaper requirement", async () => {
    const stack = await deployStack();
    const venueId = ethers.keccak256(ethers.toUtf8Bytes("unstaked-venue"));
    const types = [2]; // Outcome
    await expect(stack.venue.connect(stack.alice).createVenue(venueId, types, true))
      .to.be.revertedWithCustomError(stack.venue, "InsufficientStake");
  });

  it("reports itself as simulated so the UI can never silently overclaim", async () => {
    const stack = await deployStack();
    expect(await stack.venue.isSimulated()).to.equal(true);
  });
});
