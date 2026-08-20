import { formatUnits } from "viem";
import { loadAddressBook, signerFor, publicClientFor, explorerTx, NETWORK } from "../lib/chain.js";
import { marketFactoryAbi, outcomePoolAbi, mockERC20Abi, mockExchangeOSVenueAbi } from "../lib/abis.js";
import { appendActivity } from "../lib/store.js";

/**
 * The Liquidity Service.
 *
 * Seeds newly deployed markets with the capital the factory allocated to it out of
 * Exchange OS unified margin, and reports the standing inventory position.
 *
 * This is a separate process with a separate key, and that separation is the point. It
 * holds every LP position Weesh owns. It cannot register a market spec and it cannot
 * attest an outcome — so the actor with money riding on a result has no way to influence
 * what gets recorded as the result.
 *
 * The seed is not a giveaway. It buys YES and NO inventory at the pool's price, and when
 * the market moves against that inventory the loss is real. `report()` prints it as a P&L
 * rather than as a deployment figure.
 */

interface Proposal {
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

const STATUS_DEPLOYED = 4;

async function main() {
  const book = loadAddressBook();
  const pub = publicClientFor();
  const { wallet, account } = signerFor("liquidity");

  console.log(`\n=== Liquidity Service · ${NETWORK} ===`);
  console.log(`operator ${account.address}\n`);

  const marketIds = (await pub.readContract({
    address: book.contracts.factory,
    abi: marketFactoryAbi,
    functionName: "allMarketIds",
  })) as `0x${string}`[];

  if (marketIds.length === 0) {
    console.log("No markets yet.\n");
    return;
  }

  let seeded = 0;
  let totalDeployed = 0n;
  let totalCurrentValue = 0n;

  for (const marketId of marketIds) {
    const proposal = (await pub.readContract({
      address: book.contracts.factory,
      abi: marketFactoryAbi,
      functionName: "proposalOf",
      args: [marketId],
    })) as Proposal;

    if (proposal.status !== STATUS_DEPLOYED) continue;

    const label = `${proposal.question.slice(0, 56)}${proposal.question.length > 56 ? "…" : ""}`;

    const lp = (await pub.readContract({
      address: proposal.pool,
      abi: outcomePoolAbi,
      functionName: "lpShares",
      args: [account.address],
    })) as bigint;

    // --- Seed anything not yet funded ----------------------------------------
    if (lp === 0n) {
      const balance = (await pub.readContract({
        address: book.contracts.collateral,
        abi: mockERC20Abi,
        functionName: "balanceOf",
        args: [account.address],
      })) as bigint;

      if (balance < proposal.liquiditySeed) {
        console.log(
          `! underfunded ${label}\n` +
            `              need ${formatUnits(proposal.liquiditySeed, 18)}, hold ${formatUnits(balance, 18)}`,
        );
        continue;
      }

      console.log(`→ seeding   ${label}`);
      const approveHash = await wallet.writeContract({
        address: book.contracts.collateral,
        abi: mockERC20Abi,
        functionName: "approve",
        account,
        chain: wallet.chain,
        args: [proposal.pool, proposal.liquiditySeed],
      });
      await pub.waitForTransactionReceipt({ hash: approveHash });

      const fundHash = await wallet.writeContract({
        address: proposal.pool,
        abi: outcomePoolAbi,
        functionName: "addFunding",
        account,
        chain: wallet.chain,
        args: [proposal.liquiditySeed],
      });
      await pub.waitForTransactionReceipt({ hash: fundHash });

      console.log(`            ${formatUnits(proposal.liquiditySeed, 18)} deployed as market-making inventory`);
      console.log(`            ${explorerTx(fundHash)}`);
      seeded++;

      appendActivity({
        id: `${Date.now()}-seeded-${marketId.slice(2, 10)}`,
        timestamp: new Date().toISOString(),
        service: "liquidity",
        action: "seeded",
        marketId,
        question: proposal.question,
        summary:
          `Seeded ${formatUnits(proposal.liquiditySeed, 18)} of market-making inventory from shared unified margin. ` +
          `This is capital at risk, not a subsidy — if the seeded side loses, the capital is lost.`,
        detail: { pool: proposal.pool, seed: formatUnits(proposal.liquiditySeed, 18) },
        txHash: fundHash,
      });
      continue;
    }

    // --- Report the standing position ----------------------------------------
    const [yes, no] = (await pub.readContract({
      address: proposal.pool,
      abi: outcomePoolAbi,
      functionName: "positionOf",
      args: [account.address],
    })) as [bigint, bigint, bigint];

    const yesPrice = (await pub.readContract({
      address: proposal.pool,
      abi: outcomePoolAbi,
      functionName: "yesPrice",
    })) as bigint;
    const noPrice = 10n ** 18n - yesPrice;

    // Mark the residual inventory at the pool's own prices, plus the pool-held reserves
    // attributable to this LP. This is a mark, not a realisable exit price.
    const totalLp = (await pub.readContract({
      address: proposal.pool,
      abi: outcomePoolAbi,
      functionName: "totalLpShares",
    })) as bigint;
    const poolYes = (await pub.readContract({
      address: proposal.pool,
      abi: outcomePoolAbi,
      functionName: "yesReserve",
    })) as bigint;
    const poolNo = (await pub.readContract({
      address: proposal.pool,
      abi: outcomePoolAbi,
      functionName: "noReserve",
    })) as bigint;

    const shareYes = totalLp === 0n ? 0n : (poolYes * lp) / totalLp;
    const shareNo = totalLp === 0n ? 0n : (poolNo * lp) / totalLp;

    const marked =
      ((yes + shareYes) * yesPrice + (no + shareNo) * noPrice) / 10n ** 18n;

    totalDeployed += proposal.liquiditySeed;
    totalCurrentValue += marked;

    const pnl = marked - proposal.liquiditySeed;
    const sign = pnl >= 0n ? "+" : "";
    console.log(`· held      ${label}`);
    console.log(
      `            deployed ${formatUnits(proposal.liquiditySeed, 18)} · marked ${formatUnits(marked, 18)} · P&L ${sign}${formatUnits(pnl, 18)}`,
    );
  }

  // --- Unified margin position -----------------------------------------------
  const available = (await pub.readContract({
    address: book.contracts.venue,
    abi: mockExchangeOSVenueAbi,
    functionName: "availableMargin",
    args: [book.roles.treasury],
  })) as bigint;
  const allocated = (await pub.readContract({
    address: book.contracts.venue,
    abi: mockExchangeOSVenueAbi,
    functionName: "totalAllocatedMargin",
    args: [book.roles.treasury],
  })) as bigint;

  console.log(`\n--- Unified margin (shared across every market) ---`);
  console.log(`available  ${formatUnits(available, 18)}`);
  console.log(`allocated  ${formatUnits(allocated, 18)}`);

  if (totalDeployed > 0n) {
    const pnl = totalCurrentValue - totalDeployed;
    const sign = pnl >= 0n ? "+" : "";
    console.log(`\n--- Seeded inventory ---`);
    console.log(`deployed   ${formatUnits(totalDeployed, 18)}`);
    console.log(`marked     ${formatUnits(totalCurrentValue, 18)}`);
    console.log(`P&L        ${sign}${formatUnits(pnl, 18)}`);
  }

  console.log(`\n${seeded} market(s) seeded this run.\n`);
}

main().catch((e) => {
  console.error(`\n${e.message}\n`);
  process.exitCode = 1;
});
