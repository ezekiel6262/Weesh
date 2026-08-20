import { Shell } from "@/components/Shell";
import { Wrap, H1, Card } from "@/components/ui";
import { ActivityFeed } from "./ActivityFeed";
import { getActivity } from "@/lib/activity";
import { getPendingReviewCount } from "@/lib/markets";

export const revalidate = 15;

export const metadata = { title: "Agent activity — Weesh" };

export default async function AgentPage() {
  const [entries, pending] = await Promise.all([getActivity(), getPendingReviewCount()]);

  return (
    <Shell>
      <Wrap className="py-10">
        <div className="mx-auto max-w-[860px]">
          <H1 className="mb-3 !text-[38px]">Agent activity</H1>
          <p className="mb-8 max-w-[62ch] text-[15px] leading-relaxed text-ink-muted">
            Every decision the agents made, including the ones where they declined to act. A
            refusal is a result, not a gap — it is recorded here permanently and never rewritten.
          </p>

          {pending > 0 && (
            <Card className="mb-6 !border-l-4 !border-l-accent">
              <div className="text-[14px] leading-relaxed text-ink">
                <strong className="font-semibold">
                  {pending} market{pending === 1 ? "" : "s"} awaiting human review.
                </strong>{" "}
                The contract will not list {pending === 1 ? "it" : "them"} until a reviewer key
                calls <code className="font-mono text-[12.5px]">approveMarket</code>. This is a
                revert, not a disabled button.
              </div>
            </Card>
          )}

          <ActivityFeed entries={entries} />
        </div>
      </Wrap>
    </Shell>
  );
}
