import { Shell } from "@/components/Shell";
import { Wrap, H1 } from "@/components/ui";
import { getMarkets } from "@/lib/markets";
import { Positions } from "./Positions";

export const revalidate = 15;

export const metadata = { title: "Portfolio — Weesh" };

export default async function PortfolioPage() {
  const markets = await getMarkets();

  return (
    <Shell>
      <Wrap className="py-10">
        <H1 className="mb-3 !text-[38px]">Portfolio</H1>
        <p className="mb-8 max-w-[62ch] text-[15px] leading-relaxed text-ink-muted">
          Your positions across every Weesh market, read from the pools that hold the collateral
          behind them.
        </p>
        <Positions markets={markets} />
      </Wrap>
    </Shell>
  );
}
