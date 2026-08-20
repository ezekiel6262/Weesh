import Link from "next/link";
import { Wrap } from "./ui";

export function Footer() {
  return (
    <Wrap>
      <footer className="flex flex-wrap justify-between gap-3.5 border-t border-divider pb-11 pt-9 text-[13px] text-ink-faint">
        <span>
          © 2026 Weesh · Demo build for the OKX Web3 Developer Challenge — testnet where applicable.
        </span>
        <div className="flex gap-4">
          <Link href="/about">About</Link>
          <Link href="/agents">Agent registry</Link>
          <Link href="/docs?section=roadmap">Roadmap</Link>
        </div>
      </footer>
    </Wrap>
  );
}
