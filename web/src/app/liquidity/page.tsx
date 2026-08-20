import Link from "next/link";
import { Shell } from "@/components/Shell";
import { Wrap, H1, Card, StatCard, Btn } from "@/components/ui";
import { getMarkets, getMarginPosition } from "@/lib/markets";
import { exchangeOsSimulated } from "@/lib/config";

export const revalidate = 15;

export const metadata = { title: "Liquidity — Weesh" };

export default async function LiquidityPage() {
  const [markets, margin] = await Promise.all([getMarkets(), getMarginPosition()]);
  const seeded = markets.filter((m) => m.pool);

  const deployed = seeded.reduce((s, m) => s + Number(m.liquiditySeed), 0);
  const locked = seeded.reduce((s, m) => s + Number(m.collateralLocked), 0);

  return (
    <Shell>
      <Wrap className="py-10">
        <H1 className="mb-3 !text-[38px]">Liquidity</H1>
        <p className="mb-8 max-w-[64ch] text-[15px] leading-relaxed text-ink-muted">
          Weesh seeds its own markets. That capital is not a giveaway and not a subsidy — it buys
          YES and NO inventory at the pool&rsquo;s price and carries real market-maker risk. When
          the seeded side loses, the capital is lost.
        </p>

        <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard
            label="Capital deployed"
            value={`${deployed.toFixed(0)} wtOKB`}
            caption="Seed allocated into live market-making positions."
          />
          <StatCard
            label="Capital available"
            value={margin ? `${Number(margin.available).toFixed(0)} wtOKB` : "—"}
            caption="Sitting in shared unified margin, ready for the next market."
          />
          <StatCard
            label="Total collateral locked"
            value={`${locked.toFixed(0)} wtOKB`}
            caption="Backing every outstanding share across all pools."
          />
        </div>

        <Card className="mb-10 !border-l-4 !border-l-accent">
          <h2 className="m-0 mb-2 font-serif text-lg">Why this is one number, not one per market</h2>
          <p className="m-0 mb-3 text-[14px] leading-[1.7] text-ink-muted">
            Seed capital lives in a single Exchange OS unified-margin balance. Creating a market
            draws from that shared pot; unwinding a position returns capital to it, immediately
            available to the next market. Nothing sits siloed per market waiting to be used.
          </p>
          <p className="m-0 text-[14px] leading-[1.7] text-ink-muted">
            That is the concrete thing Weesh could not build the same way elsewhere: on a venue
            without protocol-level unified margin, every market would need its own ring-fenced
            float, and an agent creating markets continuously would run out of capital long
            before it ran out of good questions.
            {exchangeOsSimulated && (
              <>
                {" "}
                <strong className="font-semibold">
                  On this deployment the margin layer is simulated
                </strong>{" "}
                — the mechanic is modelled to the whitepaper&rsquo;s documented behaviour, not
                running against real Exchange OS contracts.{" "}
                <Link href="/docs?section=exchange-os">Why</Link>.
              </>
            )}
          </p>
        </Card>

        <h2 className="mb-4 font-serif text-2xl">Seeded vs organic depth</h2>
        {seeded.length === 0 ? (
          <Card hatch>
            <p className="m-0 text-sm leading-relaxed text-ink-muted">
              No seeded markets yet.
            </p>
          </Card>
        ) : (
          <div className="flex flex-col gap-3">
            {seeded.map((m) => {
              const seededPct = Math.min(100, Math.round(m.seededShareBps / 100));
              return (
                <Card key={m.id}>
                  <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
                    <Link href={`/markets/${m.id}`} className="text-[14.5px] text-ink hover:text-accent">
                      {m.question}
                    </Link>
                    <span className="font-mono text-[13px] text-ink-faint">
                      {seededPct}% seeded
                    </span>
                  </div>
                  <div className="flex h-2 overflow-hidden rounded-[3px] bg-divider">
                    <span className="weesh-bar-fill bg-accent" style={{ width: `${seededPct}%` }} />
                    <span
                      className="weesh-bar-fill bg-[#c9bfae]"
                      style={{ width: `${100 - seededPct}%` }}
                    />
                  </div>
                  <div className="mt-2.5 flex gap-4 text-[11.5px] text-ink-faint">
                    <span className="flex items-center gap-1.5">
                      <span className="inline-block h-2 w-2 rounded-full bg-accent" />
                      Weesh-seeded
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="inline-block h-2 w-2 rounded-full bg-[#c9bfae]" />
                      Organic / external
                    </span>
                    <span className="ml-auto font-mono">
                      {Number(m.collateralLocked).toFixed(0)} wtOKB locked
                    </span>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        <h2 className="mb-4 mt-10 font-serif text-2xl">External LP deposits</h2>
        <Card hatch>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="m-0 max-w-[52ch] text-[14px] leading-relaxed text-ink-muted">
              Third-party liquidity provision is Phase 3 work. It depends on the inventory
              accounting above being honest about losses first, which is why that dashboard shows
              a P&amp;L rather than only a deployment figure.
            </p>
            <Btn disabled variant="secondary">
              Deposit — coming soon
            </Btn>
          </div>
        </Card>
      </Wrap>
    </Shell>
  );
}
