import { expect } from "chai";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import {
  deployStack, createMarket, makeSpec, assertBacked, approveAnd,
  ONE, YES, NO, Outcome,
} from "./helpers";

/**
 * These tests exist to prove one claim: Weesh never owes more than it holds.
 * Everything else about the pool is secondary to that.
 */
describe("OutcomePool - collateral mechanics", () => {
  it("mints shares only in matched pairs, one unit of collateral per pair", async () => {
    const stack = await deployStack();
    const { pool } = await createMarket(stack);

    const seed = 10_000n * ONE;
    expect(await pool!.totalYes()).to.equal(seed);
    expect(await pool!.totalNo()).to.equal(seed);
    expect(await pool!.backing()).to.equal(seed);
    await assertBacked(pool, stack.collateral);
  });

  it("opens at 50/50 and keeps YES + NO prices summing to exactly 1", async () => {
    const stack = await deployStack();
    const { pool } = await createMarket(stack);

    expect(await pool!.yesPrice()).to.equal(ONE / 2n);
    expect((await pool!.yesPrice()) + (await pool!.noPrice())).to.equal(ONE);

    await approveAnd(stack.collateral, stack.alice, await pool!.getAddress(), 5_000n * ONE);
    await pool!.connect(stack.alice).buy(5_000n * ONE, YES, 0);

    const y = await pool!.yesPrice();
    const n = await pool!.noPrice();
    expect(y + n).to.equal(ONE);
    // Buying YES drained YES from the reserve, so YES got dearer.
    expect(y).to.be.greaterThan(ONE / 2n);
  });

  it("holds the backing invariant across a long mixed trade sequence", async () => {
    const stack = await deployStack();
    const { pool } = await createMarket(stack, { feeBps: 30 });
    const poolAddr = await pool!.getAddress();

    const traders = [stack.alice, stack.bob];
    for (let i = 0; i < 12; i++) {
      const t = traders[i % 2];
      const side = i % 3 === 0 ? NO : YES;
      const amount = BigInt(100 + i * 37) * ONE;

      await approveAnd(stack.collateral, t, poolAddr, amount);
      await pool!.connect(t).buy(amount, side, 0);
      await assertBacked(pool, stack.collateral);

      const addr = await t.getAddress();
      const bal = side ? await pool!.yesBalance(addr) : await pool!.noBalance(addr);
      if (bal > ONE) {
        await pool!.connect(t).sell(bal / 3n, side, 0);
        await assertBacked(pool, stack.collateral);
      }
    }

    expect(await pool!.yesReserve()).to.be.greaterThan(0n);
    expect(await pool!.noReserve()).to.be.greaterThan(0n);
  });

  it("lets anyone mint and burn matched sets, so a both-sides holder is never trapped", async () => {
    const stack = await deployStack();
    const { pool } = await createMarket(stack);
    const poolAddr = await pool!.getAddress();
    const alice = await stack.alice.getAddress();

    const before = await stack.collateral.balanceOf(alice);
    await approveAnd(stack.collateral, stack.alice, poolAddr, 500n * ONE);
    await pool!.connect(stack.alice).mintSet(500n * ONE);

    expect(await pool!.yesBalance(alice)).to.equal(500n * ONE);
    expect(await pool!.noBalance(alice)).to.equal(500n * ONE);

    await pool!.connect(stack.alice).burnSet(500n * ONE);
    expect(await stack.collateral.balanceOf(alice)).to.equal(before);
    await assertBacked(pool, stack.collateral);
  });

  it("pays winning shares exactly 1:1 and never more than the collateral locked", async () => {
    const stack = await deployStack();
    const spec = await makeSpec();
    const { pool, marketId } = await createMarket(stack, { spec });
    const poolAddr = await pool!.getAddress();
    const alice = await stack.alice.getAddress();

    await approveAnd(stack.collateral, stack.alice, poolAddr, 3_000n * ONE);
    await pool!.connect(stack.alice).buy(3_000n * ONE, YES, 0);
    await approveAnd(stack.collateral, stack.bob, poolAddr, 2_000n * ONE);
    await pool!.connect(stack.bob).buy(2_000n * ONE, NO, 0);

    const lockedBefore = await pool!.backing();

    await time.increaseTo(spec.resolutionTimestamp);
    await stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -8, spec.specHash);
    await time.increase(spec.challengeWindow + 1);
    await stack.attestor.finalize(marketId);

    expect(await pool!.isResolved()).to.equal(true);
    expect(await pool!.resolvedOutcome()).to.equal(Outcome.Yes);

    const aliceYes = await pool!.yesBalance(alice);
    const before = await stack.collateral.balanceOf(alice);
    await pool!.connect(stack.alice).redeem();
    expect((await stack.collateral.balanceOf(alice)) - before).to.equal(aliceYes);

    await pool!.redeemPoolReserves();

    expect(await pool!.backing()).to.be.lessThanOrEqual(lockedBefore);
    await assertBacked(pool, stack.collateral);
  });

  it("gives a losing holder nothing rather than paying them anyway", async () => {
    const stack = await deployStack();
    const spec = await makeSpec();
    const { pool, marketId } = await createMarket(stack, { spec });
    const poolAddr = await pool!.getAddress();

    await approveAnd(stack.collateral, stack.bob, poolAddr, 2_000n * ONE);
    await pool!.connect(stack.bob).buy(2_000n * ONE, NO, 0);

    await time.increaseTo(spec.resolutionTimestamp);
    await stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -8, spec.specHash);
    await time.increase(spec.challengeWindow + 1);
    await stack.attestor.finalize(marketId);

    // Bob holds only NO on a YES market. There is nothing to claim, and the pool says so.
    await expect(pool!.connect(stack.bob).redeem())
      .to.be.revertedWithCustomError(pool!, "NothingToRedeem");
  });

  it("refuses to trade once the outcome is final", async () => {
    const stack = await deployStack();
    const spec = await makeSpec();
    const { pool, marketId } = await createMarket(stack, { spec });

    await time.increaseTo(spec.resolutionTimestamp);
    await stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -8, spec.specHash);
    await time.increase(spec.challengeWindow + 1);
    await stack.attestor.finalize(marketId);

    await approveAnd(stack.collateral, stack.alice, await pool!.getAddress(), 100n * ONE);
    await expect(pool!.connect(stack.alice).buy(100n * ONE, YES, 0))
      .to.be.revertedWithCustomError(pool!, "MarketResolved");
  });

  it("refuses to pay out while the challenge window is still open", async () => {
    const stack = await deployStack();
    const spec = await makeSpec();
    const { pool, marketId } = await createMarket(stack, { spec });

    await approveAnd(stack.collateral, stack.alice, await pool!.getAddress(), 1_000n * ONE);
    await pool!.connect(stack.alice).buy(1_000n * ONE, YES, 0);

    await time.increaseTo(spec.resolutionTimestamp);
    await stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -8, spec.specHash);

    await expect(pool!.connect(stack.alice).redeem())
      .to.be.revertedWithCustomError(pool!, "MarketNotResolved");
  });

  it("returns LP capital plus residual inventory, not a guaranteed profit", async () => {
    const stack = await deployStack();
    const { pool, seed } = await createMarket(stack);
    const poolAddr = await pool!.getAddress();
    const lpAddr = await stack.liquidity.getAddress();

    await approveAnd(stack.collateral, stack.alice, poolAddr, 4_000n * ONE);
    await pool!.connect(stack.alice).buy(4_000n * ONE, YES, 0);

    const lp = await pool!.lpShares(lpAddr);
    const before = await stack.collateral.balanceOf(lpAddr);
    await pool!.connect(stack.liquidity).removeFunding(lp);
    const returned = (await stack.collateral.balanceOf(lpAddr)) - before;
    const residualNo = await pool!.noBalance(lpAddr);

    // Less cash back than went in, plus a directional NO position left over. That is
    // market-maker inventory risk showing up honestly rather than being smoothed away.
    expect(returned).to.be.lessThan(seed);
    expect(residualNo).to.be.greaterThan(0n);
    await assertBacked(pool, stack.collateral);
  });

  it("unwinds an Invalid outcome at half to each side rather than stranding capital", async () => {
    const stack = await deployStack();
    const spec = await makeSpec({ thresholdExpo: 30, threshold: 1n });
    const { pool, marketId } = await createMarket(stack, { spec });
    const alice = await stack.alice.getAddress();

    await approveAnd(stack.collateral, stack.alice, await pool!.getAddress(), 1_000n * ONE);
    await pool!.connect(stack.alice).buy(1_000n * ONE, YES, 0);

    await time.increaseTo(spec.resolutionTimestamp);
    await stack.attestor.connect(stack.resolver).attest(marketId, 24000000000n, -60, spec.specHash);
    await time.increase(spec.challengeWindow + 1);
    await stack.attestor.finalize(marketId);

    expect(await pool!.resolvedOutcome()).to.equal(Outcome.Invalid);

    const before = await stack.collateral.balanceOf(alice);
    await pool!.connect(stack.alice).redeem();
    expect((await stack.collateral.balanceOf(alice)) - before).to.be.greaterThan(0n);
    await assertBacked(pool, stack.collateral);
  });
});
