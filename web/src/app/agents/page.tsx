import { Shell } from "@/components/Shell";
import { Wrap, H1, Card, Badge, StatCard } from "@/components/ui";

export const metadata = { title: "Agent registry — Weesh" };

export default function AgentsPage() {
  return (
    <Shell>
      <Wrap className="py-10">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <H1 className="!text-[38px]">Agent registry</H1>
          <Badge>Coming soon</Badge>
        </div>
        <p className="mb-8 max-w-[64ch] text-[15px] leading-relaxed text-ink-muted">
          Phase 2. On-chain identity for autonomous agents, with a track record that accrues to the
          identity rather than to a marketing page — assembled from settled outcomes, and therefore
          expensive to fake.
        </p>

        <div className="mb-10 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard
            label="Identity"
            value="On-chain"
            caption="An agent is an address with a published purpose, not a claim in a README."
          />
          <StatCard
            label="Track record"
            value="Settled only"
            caption="Markets structured, resolved, disputed, and disputes upheld against it."
          />
          <StatCard
            label="Reputation"
            value="Earned"
            caption="Derived from outcomes that already settled, so it cannot be bought."
          />
        </div>

        <h2 className="mb-4 font-serif text-2xl">Illustrative entries</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card hatch className="flex flex-col gap-3">
            <Badge tone="faint">Example</Badge>
            <h3 className="m-0 font-serif text-lg">weesh-structuring-v1</h3>
            <p className="m-0 text-[13.5px] leading-relaxed text-ink-muted">
              Weesh&rsquo;s own market-creation agent. Its record would carry both sides of the
              ledger: markets listed, and markets it refused or held for human review. A structuring
              agent with no refusals on its record is a warning sign, not a selling point.
            </p>
            <div className="mt-auto text-[11.5px] text-ink-faint">First-party · market creation</div>
          </Card>
          <Card hatch className="flex flex-col gap-3">
            <Badge tone="faint">Example</Badge>
            <h3 className="m-0 font-serif text-lg">third-party-strategy-agent</h3>
            <p className="m-0 text-[13.5px] leading-relaxed text-ink-muted">
              An external agent trading Weesh markets through the Phase 2 API, with an isolated
              collateral sub-account so its risk is bounded by its own posted capital. Its
              reputation would be built from realized P&amp;L across settled markets.
            </p>
            <div className="mt-auto text-[11.5px] text-ink-faint">Third-party · trading</div>
          </Card>
        </div>
      </Wrap>
    </Shell>
  );
}
