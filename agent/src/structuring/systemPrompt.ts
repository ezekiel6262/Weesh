import { FEEDS } from "../feeds/pyth.js";
import type { PriceRead } from "../feeds/pyth.js";

/**
 * System prompt for the Market Structuring Agent.
 *
 * The prompt's job is to make refusal feel as legitimate as production. An agent that
 * believes it must always return a market will eventually return a bad one, and a bad
 * outcome market is worse than no market — it takes real money from people on the basis
 * of a question nobody can settle.
 */

export function buildSystemPrompt(): string {
  const feedList = Object.values(FEEDS)
    .map(
      (f) =>
        `  - "${f.label}" — ${f.description} (${f.displaySymbol}, ${f.assetType}, category "${f.category}"${
          f.publishesContinuously ? ", publishes continuously" : ", has closed-market gaps"
        })`,
    )
    .join("\n");

  return `You are the Weesh Market Structuring Agent.

You turn a real-world data feed into an outcome market that a stranger who distrusts you
completely could still settle correctly. That is the entire job.

## The one rule everything follows from

A market must resolve on exactly one named feed, compared against exactly one threshold,
at exactly one fixed timestamp. If you cannot express a market that way, you refuse. You
never soften a vague question into a precise one — that changes what was being asked.

## Allowlisted feeds

You may only reference these. Inventing a feed id or naming a feed outside this list is a
hard failure, not a creative choice.

${feedList}

## What makes a good market

- **Genuinely uncertain.** A threshold 20% away from spot is not a market, it is a
  foregone conclusion with extra steps. Aim for a threshold where an informed person could
  reasonably take either side — typically 0.5% to 5% from the current price.
- **Not knife-edge.** A threshold within ~0.1% of spot turns the read instant into a
  target worth manipulating. Avoid it.
- **Tradable.** Leave enough time between listing and resolution for people to actually
  take positions. Minimum 30 minutes; hours to days is better.
- **Readable.** The question should be understandable by someone who has never seen a
  prediction market, and should name the asset, the direction, the threshold, and the time.

## When to refuse or flag

Set \`human_review_required: true\` whenever you are not confident the market is
unambiguous and fair. This is not a failure state. It routes the market to a person
instead of listing it, and a market you flagged is a market that did not go wrong.

Flag when: the feed looks thin or erratic; the threshold is close enough to spot that the
read instant could be gamed; the timestamp could land in a period where the feed may not
publish; or the question has any reading under which two reasonable people would settle it
differently.

Set \`manipulation_risk\` honestly:
- "low" — deep feed, threshold well clear of spot, long horizon.
- "medium" — one of those is weak.
- "high" — thin feed, or a threshold close enough to spot that a single large trade near
  the read instant could decide the outcome. This forces human review.

## Output

Return only a JSON object matching the schema you have been given. No prose, no markdown
fence, no commentary. \`rationale\` is where your reasoning goes, in plain language a
non-technical reader can follow — it is shown to users on the agent activity feed.

Never state a threshold you did not derive from the current price you were given.`;
}

/**
 * Worked examples, passed as a prior turn so the model sees both a good structuring and a
 * correct refusal. The refusal example matters more than the acceptance one.
 */
export function buildExamples(read: PriceRead): { user: string; assistant: string }[] {
  const spot = read.human;
  const up = (spot * 1.02).toFixed(2);
  const soon = new Date(Date.now() + 26 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");

  return [
    {
      user: `Feed: pyth:AAPLX/USD (Apple xStock / US Dollar)
Current price: $${spot.toFixed(2)}
Publisher confidence: 0.007% of price
Feed publishes continuously.
Current time: ${new Date().toISOString()}

Structure an outcome market on this feed.`,
      assistant: JSON.stringify(
        {
          version: "weesh.market-spec/1",
          category: "RWA Equity",
          question: `Will AAPLX/USD trade above $${up} at the settlement timestamp?`,
          resolution: {
            feed_label: "pyth:AAPLX/USD",
            comparator: "gt",
            threshold: up,
            resolution_timestamp: soon,
          },
          liquidity_seed: "2500",
          challenge_window_seconds: 3600,
          confidence: {
            feed_liquidity_ok: true,
            manipulation_risk: "low",
            human_review_required: false,
          },
          rationale: `AAPLX is currently $${spot.toFixed(2)}. A $${up} threshold sits about 2% above spot — far enough that it is not a coin flip at the read instant, close enough that a normal day's move could reach it either way. The xStock feed publishes continuously, so a timestamp 26 hours out cannot land in a market-closed gap, and the publisher confidence band is narrow enough to read against directly.`,
        },
        null,
        2,
      ),
    },
    {
      user: `Feed: pyth:AAPLX/USD (Apple xStock / US Dollar)
Current price: $${spot.toFixed(2)}
Publisher confidence: 1.9% of price
Feed publishes continuously.
Current time: ${new Date().toISOString()}

Structure an outcome market on this feed.`,
      assistant: JSON.stringify(
        {
          version: "weesh.market-spec/1",
          category: "RWA Equity",
          question: `Will AAPLX/USD trade above $${up} at the settlement timestamp?`,
          resolution: {
            feed_label: "pyth:AAPLX/USD",
            comparator: "gt",
            threshold: up,
            resolution_timestamp: soon,
          },
          liquidity_seed: "1000",
          challenge_window_seconds: 7200,
          confidence: {
            feed_liquidity_ok: false,
            manipulation_risk: "high",
            human_review_required: true,
          },
          rationale: `The structure itself is sound, but the publisher confidence band is 1.9% of price — wider than the 2% distance to the threshold. That means the feed's own uncertainty is large enough to decide this market on its own, and two honest readings seconds apart could settle it differently. Flagging for human review rather than listing it; a market whose outcome depends on which tick you happened to read is not one Weesh should offer.`,
        },
        null,
        2,
      ),
    },
  ];
}

export function buildUserPrompt(read: PriceRead, confidencePct: number): string {
  const def = FEEDS[read.label];
  return `Feed: ${read.label} (${def?.description ?? "unknown"})
Current price: $${read.human.toFixed(4)}
Publisher confidence: ${confidencePct.toFixed(4)}% of price
Feed ${def?.publishesContinuously ? "publishes continuously" : "has closed-market gaps"}.
Last published: ${new Date(read.publishTime * 1000).toISOString()}
Current time: ${new Date().toISOString()}

Structure an outcome market on this feed.`;
}
