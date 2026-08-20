import { defineChain } from "viem";
import active from "./deployments/active.json";

export const xlayerTestnet = defineChain({
  id: 195,
  name: "X Layer Testnet",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: {
    default: { http: [process.env.NEXT_PUBLIC_XLAYER_TESTNET_RPC ?? "https://testrpc.xlayer.tech"] },
  },
  blockExplorers: { default: { name: "OKLink", url: "https://www.oklink.com/xlayer-test" } },
  testnet: true,
});

export const xlayer = defineChain({
  id: 196,
  name: "X Layer",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: {
    default: { http: [process.env.NEXT_PUBLIC_XLAYER_RPC ?? "https://rpc.xlayer.tech"] },
  },
  blockExplorers: { default: { name: "OKLink", url: "https://www.oklink.com/xlayer" } },
});

export interface AddressBook {
  deployed: boolean;
  network: string;
  chainId: number;
  note?: string;
  exchangeOS: { simulated: boolean; note: string };
  contracts: { collateral: string; venue: string; attestor: string; factory: string };
  venueId: string;
  roles: Record<string, string>;
}

export const addressBook = active as AddressBook;

/** True once contracts exist on the configured network. Gates every chain read. */
export const isDeployed =
  addressBook.deployed && Boolean(addressBook.contracts.factory);

export function chainForId(id: number) {
  if (id === 196) return xlayer;
  return xlayerTestnet;
}

export const activeChain = chainForId(addressBook.chainId || 195);

export function explorerAddress(addr: string): string {
  const base = activeChain.blockExplorers?.default.url;
  return base ? `${base}/address/${addr}` : "#";
}

export function explorerTx(hash: string): string {
  const base = activeChain.blockExplorers?.default.url;
  return base ? `${base}/tx/${hash}` : "#";
}

/**
 * Whether the Exchange OS venue layer is simulated.
 *
 * Read straight from the deployment record, which in turn comes from the venue contract's
 * own `isSimulated()`. When real Exchange OS contracts ship and an adapter replaces the
 * mock, this flips to false and every "simulated" banner disappears on its own — there is
 * no separate copy of this claim to remember to update.
 */
export const exchangeOsSimulated = addressBook.exchangeOS?.simulated !== false;
