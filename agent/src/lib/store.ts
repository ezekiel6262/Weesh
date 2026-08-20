import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Append-only record of what the agents did and why.
 *
 * The hash of each spec document is committed on-chain; the document itself lives here, in
 * git. That pairing is the point — anyone can hash the file in this repo and check it
 * against what the attestor stored, without trusting Weesh to serve them the right JSON.
 *
 * Deliberately a flat file rather than a database. The resolution service and the liquidity
 * service must not share mutable state (Section 6), and two processes appending to
 * separate files cannot develop a shared cache, a shared lock, or a shared assumption.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(here, "..", "..", "data");

export type ActivityAction = "created" | "refused" | "flagged" | "resolved" | "seeded" | "challenged";

export interface ActivityEntry {
  id: string;
  timestamp: string;
  action: ActivityAction;
  /** Which service wrote this. Services never write each other's logs. */
  service: "structuring" | "resolution" | "liquidity";
  marketId?: string;
  question?: string;
  summary: string;
  /** Plain-language flags shown in the UI. Never raw enum values. */
  flags?: { feed_liquidity_ok: boolean; manipulation_risk: string; human_review_required: boolean };
  detail?: Record<string, unknown>;
  txHash?: string;
}

function ensureDir(p: string) {
  fs.mkdirSync(p, { recursive: true });
}

function logPath(service: ActivityEntry["service"]) {
  return path.join(DATA_DIR, "activity", `${service}.jsonl`);
}

/**
 * Mirrors the merged log into the web package.
 *
 * The rationale an agent writes is not on-chain — only its spec hash is — so the activity
 * feed has to read the prose from somewhere. Writing it into `web/` means it ships with the
 * deployed site rather than depending on this machine's filesystem.
 */
function mirrorToWeb(): void {
  const target = path.join(here, "..", "..", "..", "web", "src", "lib", "activity.json");
  try {
    if (!fs.existsSync(path.dirname(target))) return;
    fs.writeFileSync(target, JSON.stringify(readActivity(), null, 2), "utf8");
  } catch {
    // The web package may not exist in every checkout, and a failed mirror must never take
    // down an agent run that has already written its own durable log.
  }
}

/** Appends one line. Never rewrites history — a refusal stays on the record. */
export function appendActivity(entry: ActivityEntry): void {
  const file = logPath(entry.service);
  ensureDir(path.dirname(file));
  fs.appendFileSync(file, JSON.stringify(entry) + "\n", "utf8");
  mirrorToWeb();
}

/** Reads every service log, newest first. Used by the web activity feed. */
export function readActivity(): ActivityEntry[] {
  const dir = path.join(DATA_DIR, "activity");
  if (!fs.existsSync(dir)) return [];
  const entries: ActivityEntry[] = [];
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".jsonl")) continue;
    for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
      if (line.trim()) entries.push(JSON.parse(line));
    }
  }
  return entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

/** Writes the canonical spec document whose hash is committed on-chain. */
export function saveSpecDocument(marketId: string, doc: unknown): string {
  const dir = path.join(DATA_DIR, "markets");
  ensureDir(dir);
  const file = path.join(dir, `${marketId}.json`);
  fs.writeFileSync(file, JSON.stringify(doc, null, 2), "utf8");
  return file;
}

export function readSpecDocument<T = unknown>(marketId: string): T | null {
  const file = path.join(DATA_DIR, "markets", `${marketId}.json`);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function listSpecDocuments<T = unknown>(): T[] {
  const dir = path.join(DATA_DIR, "markets");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
}
