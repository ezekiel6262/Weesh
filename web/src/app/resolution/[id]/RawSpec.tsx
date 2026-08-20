"use client";

import { useState } from "react";

export function RawSpec({ spec }: { spec: Record<string, unknown> }) {
  const [show, setShow] = useState(false);
  return (
    <div className="pt-4">
      <button
        onClick={() => setShow((s) => !s)}
        className="rounded-3xl border border-divider bg-surface px-4 py-2 text-[13px] font-semibold text-ink hover:border-accent"
      >
        {show ? "Hide raw spec" : "View raw spec"}
      </button>
      {show && (
        <pre className="mt-3 overflow-x-auto rounded-[10px] bg-bg p-4 font-mono text-[12px] leading-relaxed text-ink-muted">
          {JSON.stringify(spec, null, 2)}
        </pre>
      )}
    </div>
  );
}
