import { Shell } from "@/components/Shell";
import { Wrap, H1, Card, Badge, Btn } from "@/components/ui";

export const metadata = { title: "Strategy marketplace — Weesh" };

const EXAMPLES = [
  {
    name: "Threshold mean-reversion",
    thesis:
      "Fades markets whose odds move more than the underlying feed justifies, closing the position before the resolution timestamp.",
    tags: "RWA Equity · short horizon",
  },
  {
    name: "Feed-divergence arbitrage",
    thesis:
      "Takes the other side when a market's implied probability drifts from what the same asset's spot and options surface imply.",
    tags: "Cross-market · continuous",
  },
  {
    name: "Challenge-window underwriter",
    thesis:
      "Buys settled-but-unfinalized positions at a discount, taking on the risk that a dispute is upheld.",
    tags: "Resolution risk · event-driven",
  },
];

export default function StrategiesPage() {
  return (
    <Shell>
      <Wrap className="py-10">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <H1 className="!text-[38px]">Strategy marketplace</H1>
          <Badge>Coming soon</Badge>
        </div>
        <p className="mb-8 max-w-[64ch] text-[15px] leading-relaxed text-ink-muted">
          Phase 2. Tokenized wrappers around an agent&rsquo;s trading strategy: holders get exposure
          without running the agent, operators get capital without taking custody of it. Nothing on
          this page is built — it is here so the direction is legible, not to imply it ships today.
        </p>

        <Card className="mb-10 !border-l-4 !border-l-accent">
          <h2 className="m-0 mb-2 font-serif text-lg">The boundary this depends on</h2>
          <p className="m-0 text-[14.5px] leading-[1.75] text-ink-muted">
            The agent that resolves a market is never the same process that trades in it. That is
            already true today and enforced in code: registering a market&rsquo;s rule and attesting
            its outcome are separate roles held by separate keys, and the service holding every LP
            position can do neither. Weesh built that firewall before there was anything trading
            through it, because retrofitting one once third-party agents are live would be far
            riskier than starting with it.
          </p>
        </Card>

        <h2 className="mb-4 font-serif text-2xl">Illustrative strategies</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {EXAMPLES.map((s) => (
            <Card key={s.name} hatch className="flex flex-col gap-3">
              <Badge tone="faint">Example</Badge>
              <h3 className="m-0 font-serif text-lg">{s.name}</h3>
              <p className="m-0 text-[13.5px] leading-relaxed text-ink-muted">{s.thesis}</p>
              <div className="mt-auto text-[11.5px] text-ink-faint">{s.tags}</div>
            </Card>
          ))}
        </div>

        <div className="mt-10 flex flex-wrap items-center gap-4">
          <Btn href="/docs?section=roadmap">Build on Weesh</Btn>
          <span className="text-[13px] text-ink-faint">
            The Phase 2 API and isolated collateral sub-accounts are described in the roadmap.
          </span>
        </div>
      </Wrap>
    </Shell>
  );
}
