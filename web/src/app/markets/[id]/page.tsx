import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/Shell";
import { Wrap, H1, Card, Tag, Badge, OddsBar, DataRow, formatCountdown } from "@/components/ui";
import { getMarket } from "@/lib/markets";
import { COMPARATOR_LABEL, COMPARATOR_SYMBOL } from "@/lib/types";
import { explorerAddress } from "@/lib/config";
import { TradePanel } from "./TradePanel";

export const revalidate = 15;

export default async function MarketDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const market = await getMarket(id);
  if (!market) notFound();

  const resolvesAt = new Date(market.resolutionTimestamp * 1000);

  return (
    <Shell>
      <Wrap className="py-10">
        <div className="mb-8 flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-[62ch]">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Tag>{market.category}</Tag>
              {market.isPreview && <Badge tone="faint">Preview</Badge>}
              {market.status === "resolved" && (
                <Badge tone={market.outcome === "Yes" ? "yes" : market.outcome === "No" ? "no" : "faint"}>
                  Settled {market.outcome}
                </Badge>
              )}
              {market.status === "pending_review" && <Badge>Held for review</Badge>}
              {market.status === "challenged" && <Badge tone="no">Disputed</Badge>}
            </div>
            <H1 className="!text-[34px]">{market.question}</H1>
          </div>

          <div className="text-right">
            <div className="font-mono text-[34px] leading-none text-ink">
              {market.status === "resolved" ? "—" : formatCountdown(market.resolutionTimestamp)}
            </div>
            <div className="mt-1.5 text-[11.5px] uppercase tracking-[0.06em] text-ink-faint">
              {market.status === "resolved" ? "settled" : "until resolution"}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.6fr_1fr]">
          <div className="flex flex-col gap-5">
            {market.status !== "pending_review" && (
              <Card>
                <div className="mb-3 flex justify-between text-[15px] font-semibold">
                  <span className="text-yes">YES {market.yesPct}%</span>
                  <span className="text-no">NO {market.noPct}%</span>
                </div>
                <OddsBar yes={market.yesPct} no={market.noPct} />
                <p className="mb-0 mt-4 text-[12.5px] leading-relaxed text-ink-faint">
                  Prices come from the pool&rsquo;s constant-product reserves and always sum to
                  100, which is what lets you read them as probabilities.
                </p>
              </Card>
            )}

            <Card>
              <h2 className="m-0 mb-1 font-serif text-xl">How this resolves</h2>
              <p className="mb-3 mt-0 text-[13px] leading-relaxed text-ink-muted">
                Committed on-chain before this market accepted any collateral, and immutable
                since. There is no setter for these values.
              </p>
              <DataRow label="Source feed">{market.feedLabel}</DataRow>
              <DataRow label="Condition">
                {COMPARATOR_SYMBOL[market.comparator]} {market.threshold}{" "}
                <span className="text-ink-faint">({COMPARATOR_LABEL[market.comparator]})</span>
              </DataRow>
              <DataRow label="Resolution timestamp">{resolvesAt.toISOString()}</DataRow>
              <DataRow label="Challenge window">
                {Math.round(market.challengeWindowSeconds / 60)} min
              </DataRow>
              <DataRow label="Spec hash">
                <span className="break-all">{market.specHash.slice(0, 22)}…</span>
              </DataRow>
              <div className="pt-4">
                <Link href={`/resolution/${market.id}`}>See the full resolution record →</Link>
              </div>
            </Card>

            <Card>
              <h2 className="m-0 mb-1 font-serif text-xl">How this pays out</h2>
              <p className="m-0 mb-3 text-[14px] leading-[1.7] text-ink-muted">
                YES and NO shares are only ever created in matched pairs, and each pair is minted
                against one unit of collateral locked in this pool. When the market settles,
                winning shares redeem 1:1 against that locked collateral and losing shares are
                worth nothing.
              </p>
              <p className="m-0 mb-3 text-[14px] leading-[1.7] text-ink-muted">
                That means a payout here is a redistribution of collateral traders themselves
                posted. Weesh does not pay winners from a treasury, and there is no path in the
                contract that can create an obligation larger than the pool&rsquo;s own balance.
              </p>
              <DataRow label="Collateral locked">{market.collateralLocked} wtOKB</DataRow>
              <DataRow label="Seeded by Weesh">{(market.seededShareBps / 100).toFixed(0)}%</DataRow>
              {market.pool && (
                <DataRow label="Pool">
                  <a href={explorerAddress(market.pool)} target="_blank" rel="noreferrer">
                    {market.pool.slice(0, 10)}…
                  </a>
                </DataRow>
              )}
              <div className="pt-4">
                <Link href="/docs?section=how-liquidity-works">
                  How liquidity and collateral work →
                </Link>
              </div>
            </Card>
          </div>

          <div className="lg:sticky lg:top-6 lg:self-start">
            <TradePanel market={market} />
          </div>
        </div>
      </Wrap>
    </Shell>
  );
}
