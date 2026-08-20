import { Shell } from "@/components/Shell";
import { Wrap, H1 } from "@/components/ui";
import { getMarkets, getPendingReviewCount } from "@/lib/markets";
import { MarketsBrowser } from "./MarketsBrowser";
import Link from "next/link";

export const revalidate = 15;

export const metadata = { title: "Markets — Weesh" };

export default async function MarketsPage() {
  const [markets, pending] = await Promise.all([getMarkets(), getPendingReviewCount()]);

  return (
    <Shell>
      <Wrap className="py-10">
        <H1 className="mb-3 !text-[40px]">Markets</H1>
        <p className="mb-8 max-w-[60ch] text-[15px] leading-relaxed text-ink-muted">
          Every market here was structured by the agent against a named feed, and every one
          commits to a single resolution timestamp before it accepts a cent of collateral.
          {pending > 0 && (
            <>
              {" "}
              <Link href="/agent">
                {pending} market{pending === 1 ? " is" : "s are"} held for human review
              </Link>{" "}
              and cannot be listed until a reviewer approves them.
            </>
          )}
        </p>

        <MarketsBrowser markets={markets} />
      </Wrap>
    </Shell>
  );
}
