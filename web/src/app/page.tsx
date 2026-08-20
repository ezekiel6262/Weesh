import Link from "next/link";
import { Shell } from "@/components/Shell";
import { MarketCard } from "@/components/MarketCard";
import { Wrap, H1, H2, Card, Btn, Section } from "@/components/ui";
import { getMarkets } from "@/lib/markets";

export const revalidate = 15;

const STEPS = [
  {
    n: "01 · WATCH",
    h: "Watch",
    p: "The agent monitors trusted real-world feeds — tokenized equities, credit pools, commodities, macro data.",
  },
  {
    n: "02 · STRUCTURE",
    h: "Structure",
    p: "It writes a market with one unambiguous resolution rule. Questions it cannot make precise are refused, not softened.",
  },
  {
    n: "03 · SEED",
    h: "Seed",
    p: "It provisions liquidity from Exchange OS unified margin, so the same capital works across every market it creates.",
  },
  {
    n: "04 · RESOLVE",
    h: "Resolve",
    p: "At the fixed moment it reads the named feed, posts an on-chain attestation, and opens a challenge window before anything pays out.",
  },
];

export default async function Home() {
  const markets = await getMarkets();
  const live = markets.filter((m) => m.status !== "rejected").slice(0, 4);

  return (
    <Shell>
      <Wrap>
        <section className="py-14">
          <H1 className="mb-5 max-w-[16ch]">
            Capital markets for autonomous agents, starting with{" "}
            <span className="italic text-accent">truth</span>.
          </H1>
          <p className="mb-8 max-w-[52ch] text-lg leading-[1.65] text-ink-muted">
            Weesh is building an agent-native exchange on OKX Exchange OS. Today, that starts
            with an AI engine that creates, seeds, and transparently resolves outcome markets on
            real-world data.
          </p>
          <div className="flex flex-wrap gap-3.5">
            <Btn href="/markets">Explore live markets</Btn>
            <Btn href="/docs?section=roadmap" variant="secondary">
              See the roadmap
            </Btn>
          </div>
          <div className="mt-8 text-[12.5px] text-ink-faint">
            Built on X Layer · Exchange OS venue layer simulated · Resolved via Pyth (AAPLX/USD
            via xStocks)
          </div>
        </section>

        <section className="pb-14 pt-6">
          <H2 className="mb-5">Live now</H2>
          {live.length === 0 ? (
            <Card hatch>
              <p className="m-0 text-sm leading-relaxed text-ink-muted">
                No markets yet. The structuring agent lists one only when it can name a single
                feed, a single comparator and a single timestamp — so an empty board here means
                it has not found a candidate that clears that bar, not that it is idle.
              </p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {live.map((m) => (
                <MarketCard key={m.id} m={m} />
              ))}
            </div>
          )}
        </section>

        <Section>
          <H2 className="mb-5">How it works</H2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s) => (
              <Card key={s.n}>
                <span className="font-mono text-xs tracking-[0.06em] text-accent">{s.n}</span>
                <h3 className="mb-1.5 mt-2.5 text-[17px] font-semibold">{s.h}</h3>
                <p className="m-0 text-[13.5px] leading-[1.5] text-ink-muted">{s.p}</p>
              </Card>
            ))}
          </div>
        </Section>

        <Section>
          <Card className="!p-7">
            <p className="m-0 mb-3.5 font-serif text-[19px] leading-[1.5]">
              &ldquo;We built resolution integrity first, because a capital markets venue for
              autonomous agents is only as trustworthy as its ability to settle a disputed
              question without a human deciding the answer. Everything else — Strategy Tokens,
              Performance Shares, agents trading RWAs with each other — builds on that
              foundation.&rdquo;
            </p>
            <Link href="/docs?section=roadmap">Read the full roadmap →</Link>
          </Card>
        </Section>

        <Section>
          <div className="grid grid-cols-1 gap-14 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <H2 className="mb-4 !text-[28px]">
                Infrastructure without markets is an empty warehouse.
              </H2>
              <p className="m-0 mb-3.5 max-w-[52ch] text-[15px] leading-[1.7] text-ink-muted">
                Permissionless venue deployment, unified margin, and configurable oracle systems
                are what make an autonomous market-creation agent viable at all on this chain —
                not decoration. Weesh is the layer that turns that raw capability into a
                continuously growing, continuously liquid market surface.
              </p>
            </div>
            <Card className="!p-7">
              <p className="m-0 mb-3.5 font-serif text-[15px] leading-[1.6]">
                Chain-agnostic: the AI structuring &amp; resolution logic.
                <br />
                Exchange OS-native: venue deployment, shared liquidity, oracle configurability.
              </p>
              <Link href="/docs?section=exchange-os">See the full breakdown →</Link>
            </Card>
          </div>
        </Section>

        <Section>
          <div className="grid grid-cols-1 gap-14 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <H2 className="mb-4 !text-[28px]">Built for the long tail</H2>
              <p className="m-0 max-w-[52ch] text-[15px] leading-[1.7] text-ink-muted">
                A human-curated venue caps out around a few dozen live markets — every one
                requires someone to notice the question, write the rule, and seed the liquidity.
                Weesh removes the human bottleneck from the routine cases, and deliberately keeps
                it for the hard ones: a market the agent is unsure about is held for a person,
                and the contract will not list it until someone looks.
              </p>
            </div>
            <div />
          </div>
        </Section>
      </Wrap>
    </Shell>
  );
}
