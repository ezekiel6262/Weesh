import Link from "next/link";
import { isDeployed, exchangeOsSimulated } from "@/lib/config";

/**
 * The honesty banners.
 *
 * Both read from the deployment record rather than from a hand-maintained constant, so
 * neither can be left stale. When Exchange OS ships real contracts and an adapter replaces
 * the mock, `isSimulated()` returns false and the first banner disappears on its own.
 */

export function SimulatedVenueBanner() {
  if (!exchangeOsSimulated) return null;
  return (
    <div className="border-b border-divider bg-accent-soft/60">
      <div className="mx-auto w-full max-w-[1160px] px-5 py-2.5 text-[12.5px] leading-relaxed text-accent sm:px-8 lg:px-16">
        <strong className="font-semibold">Exchange OS venue layer is simulated.</strong>{" "}
        Exchange OS has published no contract addresses or integration spec, so venue
        deployment and unified margin run against a mock built to the whitepaper&rsquo;s
        documented mechanics. The Weesh engine above it is real.{" "}
        <Link href="/docs?section=exchange-os" className="underline">
          Why
        </Link>
      </div>
    </div>
  );
}

export function PreviewDataBanner() {
  if (isDeployed) return null;
  return (
    <div className="border-b border-divider bg-[#efe9df]">
      <div className="mx-auto w-full max-w-[1160px] px-5 py-2.5 text-[12.5px] leading-relaxed text-ink-muted sm:px-8 lg:px-16">
        <strong className="font-semibold">Preview data.</strong> No contracts are deployed on
        this network yet, so the markets below are illustrative rows for reviewing the
        interface — not live positions. Deploy with{" "}
        <code className="font-mono text-[11.5px]">npm run deploy:testnet</code> to replace them
        with real chain reads.
      </div>
    </div>
  );
}
