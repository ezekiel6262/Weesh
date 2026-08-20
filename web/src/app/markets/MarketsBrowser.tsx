"use client";

import { useMemo, useState } from "react";
import { MarketCard, FormingCard } from "@/components/MarketCard";
import type { Market } from "@/lib/types";

const CATEGORIES = ["All", "RWA Equity", "RWA Credit", "Commodity", "Macro"] as const;
const SORTS = [
  { id: "closing", label: "Closing soon" },
  { id: "newest", label: "Newest" },
  { id: "liquid", label: "Most liquid" },
] as const;

export function MarketsBrowser({ markets }: { markets: Market[] }) {
  const [category, setCategory] = useState<string>("All");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<string>("closing");

  const shown = useMemo(() => {
    let list = markets.filter((m) => m.status !== "rejected");

    if (category !== "All") list = list.filter((m) => m.category === category);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((m) => m.question.toLowerCase().includes(q));
    }

    // Settled markets always sink below live ones. "Closing soon" sorted purely by
    // timestamp would otherwise lead with markets that already resolved, since their
    // timestamps are furthest in the past.
    const rank = (s: Market["status"]) => (s === "resolved" ? 2 : s === "pending_review" ? 1 : 0);

    return [...list].sort((a, b) => {
      const byRank = rank(a.status) - rank(b.status);
      if (byRank !== 0) return byRank;
      if (sort === "newest") return b.resolutionTimestamp - a.resolutionTimestamp;
      if (sort === "liquid") return Number(b.collateralLocked) - Number(a.collateralLocked);
      return a.resolutionTimestamp - b.resolutionTimestamp;
    });
  }, [markets, category, query, sort]);

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              onClick={() => setCategory(c)}
              className={`rounded-3xl px-4 py-2 text-[13px] transition ${
                category === c
                  ? "bg-accent text-bg"
                  : "border border-divider bg-surface text-ink-muted hover:border-accent"
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search questions"
          className="ml-auto min-w-[200px] rounded-3xl border border-divider bg-surface px-4 py-2.5 text-[13px] text-ink outline-none placeholder:text-ink-faint focus:border-accent"
        />

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="rounded-3xl border border-divider bg-surface px-4 py-2.5 text-[13px] text-ink outline-none focus:border-accent"
        >
          {SORTS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((m) => (
          <MarketCard key={m.id} m={m} />
        ))}
        {/* Always last: the agent is never "done" watching. */}
        <FormingCard />
      </div>

      {shown.length === 0 && (
        <p className="mt-6 text-sm text-ink-muted">
          No markets match that filter.
        </p>
      )}
    </>
  );
}
