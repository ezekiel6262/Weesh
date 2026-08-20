"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useAccount, useConnect, useDisconnect, useChainId, useSwitchChain } from "wagmi";
import { xlayerTestnet } from "@/lib/config";

const LINKS = [
  { href: "/markets", label: "Markets" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/liquidity", label: "Liquidity" },
  { href: "/agent", label: "Agent activity" },
  { href: "/strategies", label: "Strategies", soon: true },
  { href: "/docs", label: "Docs" },
];

function Logo() {
  return (
    <svg width="20" height="20" viewBox="0 0 26 26" aria-hidden>
      <path
        d="M4 8 L13 20 L22 8"
        fill="none"
        stroke="var(--accent)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function short(addr: string) {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function Nav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { address, isConnected } = useAccount();
  const { connectors, connect, isPending, error } = useConnect();
  const { disconnect } = useDisconnect();
  const chainId = useChainId();
  const { switchChain } = useSwitchChain();

  const wrongChain = isConnected && chainId !== xlayerTestnet.id && chainId !== 196;

  return (
    <>
      <nav className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-5 sm:px-8 lg:px-16">
        <Link href="/" className="mr-auto flex items-center gap-2 font-serif text-[19px] font-semibold text-ink">
          <Logo />
          weesh
        </Link>

        <div className="flex flex-wrap gap-4">
          {LINKS.map((l) => {
            const active = pathname === l.href || pathname.startsWith(`${l.href}/`);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`text-sm ${active ? "text-accent" : "text-ink-muted hover:text-accent"}`}
              >
                {l.label}
                {l.soon && (
                  <span className="ml-1 text-[10px] uppercase tracking-[0.04em] text-ink-faint">
                    soon
                  </span>
                )}
              </Link>
            );
          })}
        </div>

        {wrongChain && (
          <button
            onClick={() => switchChain({ chainId: xlayerTestnet.id })}
            className="rounded-3xl border border-no px-4 py-2 text-[13px] font-semibold text-no"
          >
            Switch to X Layer
          </button>
        )}

        {isConnected && address ? (
          <button
            onClick={() => disconnect()}
            className="rounded-3xl border border-divider bg-surface px-5 py-3 font-mono text-[13px] text-ink hover:border-accent"
            title="Disconnect"
          >
            {short(address)}
          </button>
        ) : (
          <button
            onClick={() => setOpen(true)}
            className="rounded-3xl border border-divider bg-surface px-5 py-3 text-sm font-semibold text-ink hover:border-accent"
          >
            Connect wallet
          </button>
        )}
      </nav>

      {open && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-[rgba(36,31,26,0.45)] p-5"
          onClick={() => setOpen(false)}
        >
          <div
            className="flex w-full max-w-[420px] flex-col gap-3.5 rounded-2xl bg-surface p-6"
            style={{ boxShadow: "var(--shadow-modal)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="m-0 font-serif text-xl">Connect a wallet</h3>
            <p className="m-0 text-sm text-ink-muted">
              Choose a wallet to connect to Weesh on X Layer.
            </p>

            <div className="flex flex-col gap-2">
              {connectors.map((c) => (
                <button
                  key={c.uid}
                  disabled={isPending}
                  onClick={() => {
                    connect({ connector: c });
                    setOpen(false);
                  }}
                  className="rounded-[10px] border border-divider bg-surface px-5 py-3 text-left text-sm font-semibold text-ink hover:border-accent disabled:opacity-50"
                >
                  {c.name}
                </button>
              ))}
              <button
                disabled
                title="WalletConnect needs a project id from WalletConnect Cloud — not configured in this build."
                className="cursor-not-allowed rounded-[10px] border border-divider bg-surface px-5 py-3 text-left text-sm font-semibold text-ink-faint"
              >
                WalletConnect
                <span className="ml-2 text-[10px] uppercase tracking-[0.06em]">not configured</span>
              </button>
            </div>

            {error && <p className="m-0 text-[13px] text-no">{error.message}</p>}

            <button
              onClick={() => setOpen(false)}
              className="rounded-3xl bg-accent px-5 py-3 text-sm font-semibold text-bg"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
