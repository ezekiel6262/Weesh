"use client";

import { WagmiProvider, createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { xlayer, xlayerTestnet } from "@/lib/config";

/**
 * Wallet connection via injected providers only.
 *
 * OKX Wallet and MetaMask both inject, so they work with no external configuration.
 * WalletConnect is deliberately absent rather than half-wired: it needs a project id from
 * a WalletConnect Cloud account, and a button that silently fails is worse than a button
 * that is honestly marked unavailable.
 */

const okxWallet = injected({
  target() {
    const w = typeof window !== "undefined" ? (window as unknown as Record<string, unknown>) : {};
    return {
      id: "okxWallet",
      name: "OKX Wallet",
      provider: (w.okxwallet ?? undefined) as never,
    };
  },
});

export const wagmiConfig = createConfig({
  chains: [xlayerTestnet, xlayer],
  connectors: [okxWallet, injected({ target: "metaMask" }), injected()],
  transports: {
    [xlayerTestnet.id]: http(),
    [xlayer.id]: http(),
  },
  ssr: true,
});

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
