"use client";

import { formatUnits } from "viem";
import { useAccount, useReadContracts } from "wagmi";
import Link from "next/link";
import { outcomePoolAbi } from "@/lib/abis";
import { Card, StatCard } from "@/components/ui";
import type { Market } from "@/lib/types";

/**
 * Positions, read straight from each pool's own balances.
 *
 * P&L is marked at the pool's current price, which is a mark and not a realisable exit —
 * selling a large position moves the price against you. The caption says so rather than
 * presenting the mark as cash.
 */
export function Positions({ markets }: { markets: Market[] }) {
  const { address, isConnected } = useAccount();
  const tradable = markets.filter((m) => m.pool);

  const { data } = useReadContracts({
    contracts: tradable.flatMap((m) => [
      {
        address: m.pool as `0x${string}`,
        abi: outcomePoolAbi,
        functionName: "positionOf",
        args: [address ?? "0x0000000000000000000000000000000000000000"],
      } as const,
    ]),
    query: { enabled: Boolean(address) && tradable.length > 0 },
  });

  if (!isConnected) {
    return (
      <Card hatch>
        <p className="m-0 text-sm leading-relaxed text-ink-muted">
          Connect a wallet to see your positions. Weesh reads them from each pool&rsquo;s own
          balances — there is no separate account system holding a second version of them.
        </p>
      </Card>
    );
  }

  const rows = tradable
    .map((m, i) => {
      const res = data?.[i]?.result as readonly [bigint, bigint, bigint] | undefined;
      if (!res) return null;
      const [yes, no] = res;
      if (yes === 0n && no === 0n) return null;

      const side = yes > no ? "YES" : "NO";
      const size = yes > no ? yes : no;
      const price = side === "YES" ? m.yesPct : m.noPct;
      const marked = (Number(formatUnits(size, 18)) * price) / 100;

      return { m, side, size: Number(formatUnits(size, 18)), price, marked };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const openCount = rows.length;
  const marked = rows.reduce((s, r) => s + r.marked, 0);

  if (openCount === 0) {
    return (
      <Card hatch>
        <p className="m-0 text-sm leading-relaxed text-ink-muted">
          No open positions on this address.
        </p>
      </Card>
    );
  }

  return (
    <>
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Open positions" value={String(openCount)} />
        <StatCard label="Marked value" value={`${marked.toFixed(2)} wtOKB`} />
        <StatCard
          label="Settled"
          value={String(rows.filter((r) => r.m.finalized).length)}
          caption="Markets you hold that have already resolved."
        />
      </div>

      <Card className="!p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-[13.5px]">
            <thead>
              <tr className="border-b border-divider text-left text-[11.5px] uppercase tracking-[0.06em] text-ink-faint">
                <th className="p-4 font-medium">Market</th>
                <th className="p-4 font-medium">Side</th>
                <th className="p-4 text-right font-medium">Shares</th>
                <th className="p-4 text-right font-medium">Price</th>
                <th className="p-4 text-right font-medium">Marked</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.m.id} className="border-b border-divider last:border-0">
                  <td className="max-w-[320px] p-4">
                    <Link href={`/markets/${r.m.id}`}>{r.m.question}</Link>
                  </td>
                  <td className={`p-4 font-semibold ${r.side === "YES" ? "text-yes" : "text-no"}`}>
                    {r.side}
                  </td>
                  <td className="p-4 text-right font-mono">{r.size.toFixed(2)}</td>
                  <td className="p-4 text-right font-mono">{r.price}¢</td>
                  <td className="p-4 text-right font-mono">{r.marked.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <p className="mt-4 text-[12.5px] leading-relaxed text-ink-faint">
        Marked at each pool&rsquo;s current price. That is a mark, not an exit price — selling a
        large position moves the price against you, and a settled market pays winning shares
        1:1 regardless of what the mark said beforehand.
      </p>
    </>
  );
}
