import Link from "next/link";
import { Card, Tag, OddsBar, Badge, formatCountdown, formatAgo } from "./ui";
import type { Market } from "@/lib/types";

function statusLine(m: Market): string {
  switch (m.status) {
    case "resolved":
      return `resolved ${formatAgo(m.attestation?.attestedAt ?? m.resolutionTimestamp)}`;
    case "challenged":
      return `disputed · ${m.openChallenges} open`;
    case "attested":
      return `challenge window · ${formatCountdown(
        (m.attestation?.attestedAt ?? 0) + m.challengeWindowSeconds,
      )} left`;
    case "pending_review":
      return "awaiting human review";
    case "rejected":
      return "refused by reviewer";
    default:
      return `open · resolves in ${formatCountdown(m.resolutionTimestamp)}`;
  }
}

export function MarketCard({ m }: { m: Market }) {
  // A market held for review has no pool, no odds, and nothing to trade. Showing it with
  // an odds bar would imply a market exists where the chain refuses to create one.
  const gated = m.status === "pending_review" || m.status === "rejected";

  const body = (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Tag>{m.category}</Tag>
        {m.isPreview && <Badge tone="faint">Preview</Badge>}
        {m.status === "resolved" && (
          <Badge tone={m.outcome === "Yes" ? "yes" : m.outcome === "No" ? "no" : "faint"}>
            {m.outcome}
          </Badge>
        )}
        {m.status === "pending_review" && <Badge>Held for review</Badge>}
        {m.status === "challenged" && <Badge tone="no">Disputed</Badge>}
      </div>

      <div className="min-h-[44px] text-[15px] leading-[1.4]">{m.question}</div>

      {gated ? (
        <p className="m-0 text-[12.5px] leading-relaxed text-ink-muted">
          {m.status === "pending_review"
            ? "The agent flagged this market, so the contract will not list it until a reviewer approves it."
            : "A reviewer refused this market. It cannot be deployed."}
        </p>
      ) : (
        <>
          <OddsBar yes={m.yesPct} no={m.noPct} />
          <div className="flex justify-between text-[13px] font-semibold">
            <span className="text-yes">YES {m.yesPct}%</span>
            <span className="text-no">NO {m.noPct}%</span>
          </div>
        </>
      )}

      <div className="flex justify-between text-[11.5px] text-ink-faint">
        <span>{statusLine(m)}</span>
        <span>Agent-created</span>
      </div>
    </>
  );

  const className = "flex flex-col gap-3 text-ink transition hover:-translate-y-0.5";

  if (gated || m.isPreview) {
    return (
      <Card hatch={gated} settled={m.status === "resolved"} className={className}>
        {body}
      </Card>
    );
  }

  return (
    <Link href={`/markets/${m.id}`} className="block">
      <Card settled={m.status === "resolved"} className={className}>
        {body}
      </Card>
    </Link>
  );
}

/** The always-present "forming" card — the empty/loading state, shown as a real design. */
export function FormingCard() {
  return (
    <Card hatch className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Tag>Forming</Tag>
      </div>
      <div className="min-h-[44px] text-[15px] leading-[1.4]">
        The agent is evaluating a candidate market on this feed.
      </div>
      <p className="m-0 text-[12.5px] leading-relaxed text-ink-muted">
        A market appears here only once its resolution rule names one feed, one comparator and
        one timestamp. Candidates that cannot meet that bar are refused rather than softened.
      </p>
      <div className="text-[11.5px] text-ink-faint">Watching · no market yet</div>
    </Card>
  );
}
