"use client";

import { useState } from "react";
import Link from "next/link";
import { Card, Badge, Mono } from "@/components/ui";
import type { AgentActivityEntry } from "@/lib/types";

const ACTION_TONE: Record<string, "accent" | "yes" | "no" | "faint"> = {
  created: "accent",
  resolved: "accent",
  seeded: "accent",
  flagged: "faint",
  refused: "no",
  challenged: "no",
};

const ACTION_LABEL: Record<string, string> = {
  created: "Created",
  resolved: "Resolved",
  seeded: "Seeded",
  flagged: "Held for review",
  refused: "Refused",
  challenged: "Challenged",
};

/** Plain-language flag rows. Raw enum values never reach the user. */
function Flags({ flags }: { flags: NonNullable<AgentActivityEntry["flags"]> }) {
  const rows = [
    {
      label: "Feed deep and current enough to resolve against",
      ok: flags.feed_liquidity_ok,
    },
    {
      label: "Manipulation risk at the read instant",
      ok: flags.manipulation_risk === "low",
      note: flags.manipulation_risk,
    },
    {
      label: "Cleared for automatic listing",
      ok: !flags.human_review_required,
      note: flags.human_review_required ? "held for a person" : undefined,
    },
  ];

  return (
    <div className="mt-4 flex flex-col gap-2 border-t border-divider pt-4">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2.5 text-[13px]">
          <span
            className="inline-block h-2 w-2 shrink-0 rounded-full"
            style={{ background: r.ok ? "var(--yes)" : "var(--no)" }}
          />
          <span className="text-ink-muted">{r.label}</span>
          {r.note && <span className="text-ink-faint">— {r.note}</span>}
        </div>
      ))}
    </div>
  );
}

export function ActivityFeed({ entries }: { entries: AgentActivityEntry[] }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});

  if (entries.length === 0) {
    return (
      <Card hatch>
        <p className="m-0 text-sm leading-relaxed text-ink-muted">
          No agent activity recorded yet. Run the structuring agent to populate this log —
          entries appear here whether the agent listed a market, held one for review, or
          refused to create one at all.
        </p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {entries.map((e) => {
        const isOpen = open[e.id];
        return (
          <Card key={e.id} className="!p-0">
            <button
              onClick={() => setOpen((s) => ({ ...s, [e.id]: !s[e.id] }))}
              className="flex w-full items-start gap-4 p-5 text-left"
            >
              <Mono className="mt-0.5 shrink-0 text-[11.5px] text-ink-faint">
                {new Date(e.timestamp).toISOString().slice(5, 16).replace("T", " ")}
              </Mono>

              <div className="min-w-0 flex-1">
                <div className="mb-1.5 flex flex-wrap items-center gap-2">
                  <Badge tone={ACTION_TONE[e.action] ?? "faint"}>
                    {ACTION_LABEL[e.action] ?? e.action}
                  </Badge>
                  <span className="text-[11px] uppercase tracking-[0.06em] text-ink-faint">
                    {e.service}
                  </span>
                  {e.isPreview && <Badge tone="faint">Preview</Badge>}
                </div>
                <div className="text-[14.5px] leading-snug">{e.question ?? e.summary}</div>
              </div>

              <span
                className={`mt-1 shrink-0 text-ink-faint transition-transform ${isOpen ? "rotate-90" : ""}`}
              >
                ›
              </span>
            </button>

            {isOpen && (
              <div className="px-5 pb-5">
                <p className="m-0 text-[14px] leading-[1.7] text-ink-muted">{e.summary}</p>
                {e.flags && <Flags flags={e.flags} />}
                {e.marketId && !e.isPreview && (
                  <div className="mt-4">
                    <Link href={`/resolution/${e.marketId}`} className="text-[13px]">
                      See the resolution record →
                    </Link>
                  </div>
                )}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
