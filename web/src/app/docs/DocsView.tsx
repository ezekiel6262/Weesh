"use client";

import { useState, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { DOC_SECTIONS } from "./content";

export function DocsView() {
  const params = useSearchParams();
  const initial = params.get("section") ?? DOC_SECTIONS[0].id;
  const [section, setSection] = useState(
    DOC_SECTIONS.some((s) => s.id === initial) ? initial : DOC_SECTIONS[0].id,
  );
  const [search, setSearch] = useState("");

  const listed = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return DOC_SECTIONS;
    return DOC_SECTIONS.filter((s) => s.label.toLowerCase().includes(q));
  }, [search]);

  const current = DOC_SECTIONS.find((s) => s.id === section) ?? DOC_SECTIONS[0];

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[220px_1fr]">
      <aside className="lg:sticky lg:top-6 lg:self-start">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter sections"
          className="mb-3 w-full rounded-3xl border border-divider bg-surface px-4 py-2.5 text-[13px] text-ink outline-none placeholder:text-ink-faint focus:border-accent"
        />
        <nav className="flex flex-col gap-0.5">
          {listed.map((s) => (
            <button
              key={s.id}
              onClick={() => setSection(s.id)}
              className={`rounded-lg px-3 py-2 text-left text-[13.5px] transition ${
                s.id === section
                  ? "bg-accent-soft font-semibold text-accent"
                  : "text-ink-muted hover:text-accent"
              }`}
            >
              {s.label}
            </button>
          ))}
          {listed.length === 0 && (
            <p className="px-3 py-2 text-[13px] text-ink-faint">No sections match.</p>
          )}
        </nav>
      </aside>

      <article className="max-w-[68ch]">
        <h2 className="m-0 mb-6 font-serif text-[32px] font-medium">{current.title}</h2>
        {current.body}
      </article>
    </div>
  );
}
