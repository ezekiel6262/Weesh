"use client";

import { useState } from "react";
import { parseUnits, formatUnits } from "viem";
import {
  useAccount, useReadContract, useWriteContract, useWaitForTransactionReceipt,
} from "wagmi";
import { outcomePoolAbi, mockERC20Abi } from "@/lib/abis";
import { addressBook } from "@/lib/config";
import type { Market } from "@/lib/types";
import { Card, Btn } from "@/components/ui";

/**
 * Buy YES or NO.
 *
 * Two transactions: approve the pool for the collateral, then buy. The quote comes from
 * the pool's own `calcBuy`, so the number shown is the number the contract will honour
 * rather than a client-side approximation of it.
 */
export function TradePanel({ market }: { market: Market }) {
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [amount, setAmount] = useState("100");
  const { address, isConnected } = useAccount();

  const pool = market.pool as `0x${string}` | null;
  const collateral = addressBook.contracts.collateral as `0x${string}`;

  const parsed = (() => {
    try {
      return amount && Number(amount) > 0 ? parseUnits(amount, 18) : 0n;
    } catch {
      return 0n;
    }
  })();

  const { data: quote } = useReadContract({
    address: pool ?? undefined,
    abi: outcomePoolAbi,
    functionName: "calcBuy",
    args: [parsed, side === "yes"],
    query: { enabled: Boolean(pool) && parsed > 0n },
  });

  const { data: allowance } = useReadContract({
    address: collateral,
    abi: mockERC20Abi,
    functionName: "allowance",
    args: [address ?? "0x0000000000000000000000000000000000000000", pool ?? "0x0000000000000000000000000000000000000000"],
    query: { enabled: Boolean(pool && address) },
  });

  const { data: balance } = useReadContract({
    address: collateral,
    abi: mockERC20Abi,
    functionName: "balanceOf",
    args: [address ?? "0x0000000000000000000000000000000000000000"],
    query: { enabled: Boolean(address) },
  });

  const { writeContract, data: hash, isPending, error, reset } = useWriteContract();
  const { isLoading: confirming, isSuccess } = useWaitForTransactionReceipt({ hash });

  const price = side === "yes" ? market.yesPct : market.noPct;
  const shares = quote ? Number(formatUnits(quote as bigint, 18)) : 0;
  const needsApproval = parsed > 0n && (allowance === undefined || (allowance as bigint) < parsed);
  const tradeable = market.status === "open" && Boolean(pool);

  function onApprove() {
    if (!pool) return;
    reset();
    writeContract({
      address: collateral,
      abi: mockERC20Abi,
      functionName: "approve",
      args: [pool, parsed],
    });
  }

  function onBuy() {
    if (!pool) return;
    reset();
    // minSharesOut floors at 99% of quote — enough to block a sandwich, loose enough that
    // an honest price move between quote and mine does not revert the trade.
    const min = quote ? ((quote as bigint) * 99n) / 100n : 0n;
    writeContract({
      address: pool,
      abi: outcomePoolAbi,
      functionName: "buy",
      args: [parsed, side === "yes", min],
    });
  }

  if (!tradeable) {
    return (
      <Card>
        <h3 className="m-0 mb-2 font-serif text-lg">Trading closed</h3>
        <p className="m-0 text-[13.5px] leading-relaxed text-ink-muted">
          {market.status === "pending_review"
            ? "This market is held for human review. The contract will not list it — and therefore will not accept a trade — until a reviewer approves it."
            : market.status === "resolved"
              ? "This market has settled. Winning shares can be redeemed for the collateral behind them."
              : "The feed has been read and the outcome is in its challenge window. Trading stops the moment a result exists, so nobody can trade against a known outcome."}
        </p>
      </Card>
    );
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2">
        {(["yes", "no"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setSide(s)}
            className={`rounded-[10px] px-4 py-3 text-sm font-semibold uppercase tracking-wide transition ${
              side === s
                ? s === "yes"
                  ? "bg-yes text-bg"
                  : "bg-no text-bg"
                : "border border-divider bg-surface text-ink-muted hover:border-accent"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-[12px] uppercase tracking-[0.06em] text-ink-faint">Amount (wtOKB)</span>
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          inputMode="decimal"
          className="rounded-[10px] border border-divider bg-bg px-4 py-3 font-mono text-[15px] text-ink outline-none focus:border-accent"
        />
      </label>

      <div className="flex flex-col gap-1.5 text-[13px]">
        <div className="flex justify-between">
          <span className="text-ink-muted">Current price</span>
          <span className="font-mono">{price}¢</span>
        </div>
        <div className="flex justify-between">
          <span className="text-ink-muted">Shares received</span>
          <span className="font-mono">{shares > 0 ? shares.toFixed(2) : "—"}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-ink-muted">Payout if {side.toUpperCase()}</span>
          <span className="font-mono">{shares > 0 ? shares.toFixed(2) : "—"} wtOKB</span>
        </div>
        {balance !== undefined && (
          <div className="flex justify-between text-ink-faint">
            <span>Your balance</span>
            <span className="font-mono">{Number(formatUnits(balance as bigint, 18)).toFixed(2)}</span>
          </div>
        )}
      </div>

      {!isConnected ? (
        <p className="m-0 text-[13px] text-ink-muted">Connect a wallet to trade.</p>
      ) : needsApproval ? (
        <Btn onClick={onApprove} disabled={isPending || confirming || parsed === 0n}>
          {isPending || confirming ? "Approving…" : "Approve wtOKB"}
        </Btn>
      ) : (
        <Btn onClick={onBuy} disabled={isPending || confirming || parsed === 0n}>
          {isPending || confirming ? "Confirming…" : `Buy ${side.toUpperCase()}`}
        </Btn>
      )}

      {isSuccess && <p className="m-0 text-[13px] text-yes">Confirmed.</p>}
      {error && (
        <p className="m-0 break-words text-[12.5px] leading-relaxed text-no">
          {error.message.split("\n")[0]}
        </p>
      )}

      <p className="m-0 border-t border-divider pt-3 text-[12px] leading-relaxed text-ink-faint">
        Every share you buy is backed 1:1 by collateral locked in this pool. A payout
        redistributes what traders posted — it is never an open-ended obligation.
      </p>
    </Card>
  );
}
