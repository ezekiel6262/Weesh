import { Suspense } from "react";
import { Shell } from "@/components/Shell";
import { Wrap, H1 } from "@/components/ui";
import { DocsView } from "./DocsView";

export const metadata = { title: "Docs — Weesh" };

export default function DocsPage() {
  return (
    <Shell>
      <Wrap className="py-10">
        <H1 className="mb-8 !text-[38px]">Docs</H1>
        <Suspense fallback={<p className="text-sm text-ink-muted">Loading…</p>}>
          <DocsView />
        </Suspense>
      </Wrap>
    </Shell>
  );
}
