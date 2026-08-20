import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/Shell";
import { Wrap, H1, Card, Badge, DataRow, formatCountdown, formatAgo } from "@/components/ui";
import { getMarket } from "@/lib/markets";
import { COMPARATOR_LABEL, COMPARATOR_SYMBOL } from "@/lib/types";
import { explorerAddress } from "@/lib/config";
import { RawSpec } from "./RawSpec";

export const revalidate = 15;

export default async function ResolutionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const market = await getMarket(id);
  if (!market) notFound();

  const att = market.attestation;
  const windowClosesAt = att ? att.attestedAt + market.challengeWindowSeconds : null;

  return (
    <Shell>
      <Wrap className="py-10">
        <div className="mx-auto max-w-[820px]">
          <Link href={`/markets/${market.id}`} className="text-[13px]">
            ← Back to market
          </Link>

          <H1 className="mb-3 mt-4 !text-[32px]">Resolution record</H1>
          <p className="mb-8 text-[15px] leading-relaxed text-ink-muted">{market.question}</p>

          <div className="flex flex-col gap-5">
            <Card>
              <h2 className="m-0 mb-1 font-serif text-xl">Resolution criteria</h2>
              <p className="mb-3 mt-0 text-[13px] leading-relaxed text-ink-muted">
                Committed before this market could hold collateral. The attestor has no function
                that edits a spec, so what you see here is what the market was created with.
              </p>
              <DataRow label="Source feed">{market.feedLabel}</DataRow>
              <DataRow label="Comparator">
                {COMPARATOR_SYMBOL[market.comparator]}{" "}
                <span className="text-ink-faint">({COMPARATOR_LABEL[market.comparator]})</span>
              </DataRow>
              <DataRow label="Threshold">{market.threshold}</DataRow>
              <DataRow label="Resolution timestamp">
                {new Date(market.resolutionTimestamp * 1000).toISOString()}
              </DataRow>
              <DataRow label="Spec hash">
                <span className="break-all">{market.specHash}</span>
              </DataRow>

              <RawSpec
                spec={{
                  feed_label: market.feedLabel,
                  comparator: market.comparator,
                  threshold: market.threshold,
                  resolution_timestamp: new Date(market.resolutionTimestamp * 1000).toISOString(),
                  challenge_window_seconds: market.challengeWindowSeconds,
                  spec_hash: market.specHash,
                }}
              />
            </Card>

            <Card>
              <h2 className="m-0 mb-1 font-serif text-xl">Attestation record</h2>
              {att ? (
                <>
                  <p className="mb-3 mt-0 text-[13px] leading-relaxed text-ink-muted">
                    The resolution agent reported the feed value. The contract derived the outcome
                    itself from the comparator above — the agent never submits an outcome.
                  </p>
                  <DataRow label="Feed value read">
                    {att.humanValue} <span className="text-ink-faint">(raw {att.feedValue}, expo {att.feedExpo})</span>
                  </DataRow>
                  <DataRow label="Block number">{att.blockNumber || "—"}</DataRow>
                  <DataRow label="Attested at">
                    {new Date(att.attestedAt * 1000).toISOString()}
                  </DataRow>
                  <DataRow label="Outcome">
                    <span
                      className={
                        att.outcome === "Yes" ? "text-yes" : att.outcome === "No" ? "text-no" : "text-ink-faint"
                      }
                    >
                      {att.outcome.toUpperCase()}
                    </span>
                  </DataRow>
                </>
              ) : (
                <p className="m-0 text-[14px] leading-relaxed text-ink-muted">
                  Not yet attested. The feed will be read at the committed timestamp
                  {market.status === "open" && <> — {formatCountdown(market.resolutionTimestamp)} from now</>}.
                  Reading it early is rejected by the contract.
                </p>
              )}
            </Card>

            <Card>
              <h2 className="m-0 mb-1 font-serif text-xl">Challenge window</h2>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {!att ? (
                  <Badge tone="faint">Not open yet</Badge>
                ) : market.finalized ? (
                  <Badge tone="faint">Closed</Badge>
                ) : market.openChallenges > 0 ? (
                  <Badge tone="no">Disputed — settlement blocked</Badge>
                ) : market.challengeWindowRemaining > 0 ? (
                  <Badge>Open</Badge>
                ) : (
                  <Badge tone="faint">Elapsed — awaiting finalization</Badge>
                )}
              </div>

              <DataRow label="Duration">
                {Math.round(market.challengeWindowSeconds / 60)} minutes
              </DataRow>
              <DataRow label="Disputes raised">{market.openChallenges}</DataRow>
              {windowClosesAt && (
                <DataRow label={market.finalized ? "Closed" : "Closes"}>
                  {market.challengeWindowRemaining > 0
                    ? `in ${formatCountdown(windowClosesAt)}`
                    : formatAgo(windowClosesAt)}
                </DataRow>
              )}

              <p className="mb-0 mt-4 text-[13.5px] leading-relaxed text-ink-muted">
                While this window is open, nothing pays out. Anyone can dispute an attestation by
                posting a bond, and a single open dispute blocks settlement for the whole market
                until it is adjudicated — a disputed market stalls rather than settling wrongly.
                Once the window closes unchallenged, anyone can finalize it; settlement never
                waits on Weesh choosing to act.
              </p>
            </Card>

            <Card>
              <h2 className="m-0 mb-2 font-serif text-xl">Why this is checkable</h2>
              <p className="m-0 mb-3 text-[14px] leading-[1.7] text-ink-muted">
                You do not have to trust Weesh to verify this market. The feed is named, the
                timestamp is fixed, and both were committed on-chain before anyone could take a
                position. Fetch the same feed at the same instant yourself and you should get the
                attested value — if you do not, the challenge window is there for exactly that.
              </p>
              <p className="m-0 mb-3 text-[14px] leading-[1.7] text-ink-muted">
                The process that resolves this market holds no position in it. Registering a
                market&rsquo;s rule and attesting its outcome are separate on-chain roles held by
                separate keys, and the pool that holds the collateral can only read the
                attestor — it has no way to write to it.
              </p>
              {market.pool && (
                <DataRow label="Pool contract">
                  <a href={explorerAddress(market.pool)} target="_blank" rel="noreferrer">
                    {market.pool}
                  </a>
                </DataRow>
              )}
              <div className="pt-4">
                <Link href="/docs?section=how-resolution-works">
                  How resolution works, in full →
                </Link>
              </div>
            </Card>
          </div>
        </div>
      </Wrap>
    </Shell>
  );
}
