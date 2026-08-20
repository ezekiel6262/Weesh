import "server-only";
import recorded from "./activity.json";
import { PREVIEW_ACTIVITY } from "./preview";
import type { AgentActivityEntry } from "./types";

/**
 * The agent activity log.
 *
 * Written by the agent services and mirrored into this package, because the rationale text
 * is off-chain — only its spec hash is committed. When no agent has run yet, preview rows
 * stand in and are badged as such.
 */
export async function getActivity(): Promise<AgentActivityEntry[]> {
  const entries = recorded as AgentActivityEntry[];
  if (!entries || entries.length === 0) return PREVIEW_ACTIVITY;
  return [...entries].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}
