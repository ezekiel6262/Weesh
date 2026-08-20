import { createPublicClient, createWalletClient, defineChain, http, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(here, "..", "..", "..", ".env") });
dotenv.config();

/**
 * Chain plumbing shared by the agent services.
 *
 * Note what is NOT shared: keys. Each service calls `signerFor` with its own role and
 * gets an account loaded from that role's env var alone. There is no module-level signer
 * that any importer could reach. That is the operational half of the Section 6 firewall —
 * the resolution service literally cannot construct the liquidity service's signer,
 * because it never receives that key.
 */

export const xlayerTestnet = defineChain({
  id: 195,
  name: "X Layer Testnet",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: [process.env.XLAYER_TESTNET_RPC ?? "https://testrpc.xlayer.tech"] } },
  blockExplorers: { default: { name: "OKLink", url: "https://www.oklink.com/xlayer-test" } },
  testnet: true,
});

export const xlayer = defineChain({
  id: 196,
  name: "X Layer",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: [process.env.XLAYER_RPC ?? "https://rpc.xlayer.tech"] } },
  blockExplorers: { default: { name: "OKLink", url: "https://www.oklink.com/xlayer" } },
});

export type NetworkName = "xlayerTestnet" | "xlayer" | "localhost" | "hardhat";

export function chainFor(network: NetworkName) {
  if (network === "xlayer") return xlayer;
  if (network === "xlayerTestnet") return xlayerTestnet;
  return defineChain({
    id: 31337,
    name: "Hardhat",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } },
  });
}

export const NETWORK = (process.env.WEESH_NETWORK ?? "xlayerTestnet") as NetworkName;

export interface AddressBook {
  network: string;
  chainId: number;
  deployedAt: string;
  exchangeOS: { simulated: boolean; note: string };
  contracts: { collateral: Address; venue: Address; attestor: Address; factory: Address };
  venueId: `0x${string}`;
  roles: Record<string, Address>;
}

export function loadAddressBook(network: NetworkName = NETWORK): AddressBook {
  const file = path.join(here, "..", "..", "..", "contracts", "deployments", `${network}.json`);
  if (!fs.existsSync(file)) {
    throw new Error(
      `No address book for "${network}". Deploy first:\n  cd contracts && npm run deploy:testnet`,
    );
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function publicClientFor(network: NetworkName = NETWORK) {
  return createPublicClient({ chain: chainFor(network), transport: http() });
}

/** Roles, each backed by its own key. A service asks for exactly one. */
export type Role = "structurer" | "resolver" | "liquidity" | "deployer";

const ROLE_ENV: Record<Role, string> = {
  structurer: "STRUCTURER_PRIVATE_KEY",
  resolver: "RESOLVER_PRIVATE_KEY",
  liquidity: "LIQUIDITY_PRIVATE_KEY",
  deployer: "DEPLOYER_PRIVATE_KEY",
};

export function signerFor(role: Role, network: NetworkName = NETWORK) {
  const envName = ROLE_ENV[role];
  const key = process.env[envName] ?? (role !== "deployer" ? process.env.DEPLOYER_PRIVATE_KEY : undefined);

  if (!key) {
    throw new Error(
      `Missing ${envName}. The ${role} service needs its own key.\n` +
        `Set it in .env — see .env.example.`,
    );
  }
  if (!process.env[envName]) {
    console.warn(
      `⚠️  ${envName} is unset; falling back to DEPLOYER_PRIVATE_KEY for the "${role}" service.\n` +
        `   Fine for a local demo, wrong for anything real: the firewall between structuring,\n` +
        `   resolution and market-making only holds if these are distinct keys.`,
    );
  }

  const account = privateKeyToAccount((key.startsWith("0x") ? key : `0x${key}`) as `0x${string}`);
  const chain = chainFor(network);
  return {
    account,
    wallet: createWalletClient({ account, chain, transport: http() }),
    publicClient: createPublicClient({ chain, transport: http() }),
  };
}

export function explorerTx(hash: string, network: NetworkName = NETWORK): string {
  const base = chainFor(network).blockExplorers?.default.url;
  return base ? `${base}/tx/${hash}` : hash;
}
