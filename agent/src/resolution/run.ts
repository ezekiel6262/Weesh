import { readAt, FEEDS } from "../feeds/pyth.js";
import { loadAddressBook, signerFor, publicClientFor, explorerTx, NETWORK } from "../lib/chain.js";
import { marketFactoryAbi, resolutionAttestorAbi } from "../lib/abis.js";
import { appendActivity, readSpecDocument } from "../lib/store.js";

/**
 * The Resolution Agent.
 *
 * Sweeps every deployed market, and for any whose committed timestamp has passed:
 * reads the named feed *at that instant*, posts an attestation, and opens the challenge
 * window. Then finalizes anything whose window has closed unchallenged.
 *
 * This process holds the `resolver` key and nothing else. It cannot register a market
 * spec, it cannot deploy a market, and it holds no LP position in any pool — so it has
 * nothing to gain from any particular outcome. That is the Section 6 firewall, and it is
 * the reason this file is separate from the liquidity service rather than a mode of it.
 *
 * Note what this agent is *not* allowed to do: it reports a feed value, it does not report
 * an outcome. `ResolutionAttestor` derives YES or NO itself from the comparator committed
 * at creation. An agent that wanted to steer a market would have to misreport the price,
 * which is the falsifiable claim the challenge window exists to contest.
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

function feedLabelToKey(label: string): string | undefined {
  return Object.keys(FEEDS).find((k) => k === label);
}

async function main() {
  const book = loadAddressBook();
  const pub = publicClientFor();

  console.log(`\n=== Resolution Agent · ${NETWORK} ===\n`);

  const marketIds = (await pub.readContract({
    address: book.contracts.factory,
    abi: marketFactoryAbi,
    functionName: "allMarketIds",
  })) as `0x${string}`[];

  if (marketIds.length === 0) {
    console.log("No markets yet.\n");
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  let attested = 0;
  let finalized = 0;

  for (const marketId of marketIds) {
    const proposal = (await pub.readContract({
      address: book.contracts.factory,
      abi: marketFactoryAbi,
      functionName: "proposalOf",
      args: [marketId],
    })) as Proposal;

    if (proposal.status !== STATUS_DEPLOYED) continue;

    const spec = (await pub.readContract({
      address: book.contracts.attestor,
      abi: resolutionAttestorAbi,
      functionName: "specOf",
      args: [marketId],
    })) as {
      feedId: `0x${string}`;
      feedLabel: string;
      comparator: number;
      threshold: bigint;
      thresholdExpo: number;
      resolutionTimestamp: bigint;
      challengeWindow: bigint;
      specHash: `0x${string}`;
    };

    const attestation = (await pub.readContract({
      address: book.contracts.attestor,
      abi: resolutionAttestorAbi,
      functionName: "attestationOf",
      args: [marketId],
    })) as { attestedAt: bigint; outcome: number; exists: boolean };

    const resolveAt = Number(spec.resolutionTimestamp);
    const label = `${proposal.question.slice(0, 60)}${proposal.question.length > 60 ? "…" : ""}`;

    // --- Not due yet ----------------------------------------------------------
    if (!attestation.exists && now < resolveAt) {
      const mins = Math.round((resolveAt - now) / 60);
      console.log(`· waiting   ${label}\n            resolves in ${mins} min`);
      continue;
    }

    // --- Due: read the feed at the committed instant --------------------------
    if (!attestation.exists) {
      const key = feedLabelToKey(spec.feedLabel);
      if (!key) {
        console.log(`! skipped   ${label}\n            feed "${spec.feedLabel}" is not allowlisted in this build`);
        continue;
      }

      console.log(`→ resolving ${label}`);
      const read = await readAt(key, resolveAt);
      console.log(`            read $${read.human.toFixed(4)} at ${new Date(resolveAt * 1000).toISOString()}`);
      if (read.stalenessSeconds > 60) {
        console.log(`            ⚠ feed value is ${read.stalenessSeconds}s older than the read instant`);
      }

      const { wallet, account } = signerFor("resolver");
      const hash = await wallet.writeContract({
        address: book.contracts.attestor,
        abi: resolutionAttestorAbi,
        functionName: "attest",
        account,
        chain: wallet.chain,
        args: [marketId, read.price, read.expo, spec.specHash],
      });
      await pub.waitForTransactionReceipt({ hash });

      const posted = (await pub.readContract({
        address: book.contracts.attestor,
        abi: resolutionAttestorAbi,
        functionName: "attestationOf",
        args: [marketId],
      })) as { outcome: number };

      const outcomeName = ["Unresolved", "YES", "NO", "Invalid"][posted.outcome];
      const windowMins = Math.round(Number(spec.challengeWindow) / 60);
      console.log(`            outcome ${outcomeName} · challenge window open ${windowMins} min`);
      console.log(`            ${explorerTx(hash)}`);
      attested++;

      const doc = readSpecDocument<{ spec?: { question?: string } }>(marketId);
      appendActivity({
        id: `${Date.now()}-resolved-${marketId.slice(2, 10)}`,
        timestamp: new Date().toISOString(),
        service: "resolution",
        action: "resolved",
        marketId,
        question: doc?.spec?.question ?? proposal.question,
        summary:
          `Read ${spec.feedLabel} at the committed timestamp and posted the value on-chain. ` +
          `The outcome was derived by the contract from the comparator committed when the market was created. ` +
          `Nothing pays out until the challenge window closes.`,
        detail: {
          feedValue: read.price.toString(),
          expo: read.expo,
          readAt: resolveAt,
          stalenessSeconds: read.stalenessSeconds,
          outcome: outcomeName,
          challengeWindowSeconds: Number(spec.challengeWindow),
        },
        txHash: hash,
      });
      continue;
    }

    // --- Attested: finalize if the window has closed ---------------------------
    const [isFinal] = (await pub.readContract({
      address: book.contracts.attestor,
      abi: resolutionAttestorAbi,
      functionName: "finalOutcome",
      args: [marketId],
    })) as [boolean, number];

    if (isFinal) {
      console.log(`✓ settled   ${label}`);
      continue;
    }

    const open = (await pub.readContract({
      address: book.contracts.attestor,
      abi: resolutionAttestorAbi,
      functionName: "openChallengeCount",
      args: [marketId],
    })) as bigint;

    if (open > 0n) {
      console.log(`⚠ disputed  ${label}\n            ${open} open challenge(s); settlement is blocked until adjudication`);
      continue;
    }

    const remaining = (await pub.readContract({
      address: book.contracts.attestor,
      abi: resolutionAttestorAbi,
      functionName: "challengeWindowRemaining",
      args: [marketId],
    })) as bigint;

    if (remaining > 0n) {
      console.log(`· contestable ${label}\n            ${Math.round(Number(remaining) / 60)} min left to challenge`);
      continue;
    }

    const { wallet, account } = signerFor("resolver");
    const hash = await wallet.writeContract({
      address: book.contracts.attestor,
      abi: resolutionAttestorAbi,
      functionName: "finalize",
      account,
      chain: wallet.chain,
      args: [marketId],
    });
    await pub.waitForTransactionReceipt({ hash });
    console.log(`✓ finalized ${label}\n            ${explorerTx(hash)}`);
    finalized++;
  }

  console.log(`\n${attested} attested, ${finalized} finalized.\n`);
}

main().catch((e) => {
  console.error(`\n${e.message}\n`);
  process.exitCode = 1;
});
