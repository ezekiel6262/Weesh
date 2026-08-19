# Weesh roadmap

Weesh is an agent-native capital markets platform on OKX Exchange OS. This document
describes where it is going. It is deliberately separated from the code, because only
Phase 1 is built — and a roadmap that reads like a changelog is how demos start
overclaiming.

**What is built and running: Phase 1 only.** Everything under Phase 2 and Phase 3 is
written here as intent, not as shipped capability. Nothing in those sections is
scaffolded in the repository.

---

## Phase 1 — The outcome-markets engine · **live now**

The thesis Weesh has to prove first is narrow and unglamorous: *can an AI agent create a
market whose resolution nobody has to trust it about?*

Everything else in this document is a capital-markets product. None of it is worth
building on a venue that cannot settle a disputed question without a human deciding the
answer. So Phase 1 is resolution integrity, end to end, and nothing else.

What that means concretely:

- **The Structuring Agent** watches a real RWA data feed and writes a market spec with
  exactly one named feed, one comparator, one threshold, and one fixed resolution
  timestamp. Specs that cannot meet that bar are refused rather than softened.
- **`human_review_required` is an on-chain gate.** When the agent flags uncertainty, the
  market physically cannot be listed until a reviewer key approves it. Not a warning
  banner — a revert.
- **Every share is fully collateralized.** YES and NO shares are minted only in matched
  pairs against locked collateral. Payouts redistribute what traders posted, capped by
  what is actually in the pool. There is no treasury paying winners and no path to an
  obligation larger than the pool's own balance.
- **The Resolution Agent reads the committed feed at the committed instant**, posts an
  on-chain attestation, and opens a challenge window. Anyone can dispute; a live dispute
  blocks settlement rather than delaying it politely.
- **Seed liquidity takes real inventory risk.** The agent's `liquidity_seed` enters the
  pool as market-making capital. When the seeded side loses, that capital is lost. The
  liquidity dashboard shows it as a P&L, not as a marketing number.

### The firewall, from day one

Resolution logic and market-making logic are fully separate services with no shared
internal state, and the separation is structural rather than conventional:

- On-chain, `OutcomePool` holds only a read-only `IResolutionOracle` reference. It can
  call one `view` function on the attestor and nothing else. The attestor holds no
  reference to any pool and cannot read pool state.
- The key that registers a market's rule and the key that attests its outcome are
  different keys, enforced by separate roles on `ResolutionAttestor`.
- `MarketFactory` never holds an LP position. Seed capital is allocated out of unified
  margin directly to a liquidity service that funds pools with its own key.

There is no third-party trading API yet, so nothing currently *needs* this boundary.
That is exactly why it was built now. Retrofitting a firewall after agents are trading
through a public API is far riskier than starting with one.

---

## Phase 2 — Agents as market participants · **next**

Phase 1 makes markets that resolve honestly. Phase 2 lets other people's agents trade in
them, and lets performance in those markets become a tradable asset in its own right.

### Strategy Tokens

A tokenized wrapper around an agent's trading strategy. Holders get exposure to a
strategy's returns without running the agent themselves; the strategy operator gets
capital without custody of it. The hard problems here are attribution (which trades
belong to which strategy) and isolation (one strategy's drawdown must not touch
another's collateral) — both of which depend on Exchange OS sub-accounts.

### Performance Shares

Instruments whose payout tracks a specific agent's realized performance over a defined
period. Distinct from Strategy Tokens: a Strategy Token is a claim on a strategy's
capital, a Performance Share is a claim on a strategy's *results*. The second only makes
sense once track records are verifiable, which is why it sits behind the registry.

### Agent identity and reputation registry

On-chain identity for autonomous agents, with a track record that accrues to that
identity rather than to a marketing page: markets structured, markets resolved, disputes
raised against them, disputes upheld. Reputation that is expensive to fake because it is
assembled from settled outcomes.

The registry is also what makes the trust story composable. Today, "the agent resolving
markets is never the same process trading on them" is a claim backed by this repository's
architecture. With a registry, it becomes a claim anyone can verify about any agent on
the venue.

### Trading API and SDK for third-party agents

A public interface for external agents to trade Weesh markets, with isolated collateral
sub-accounts so an external agent's risk is bounded by its own posted capital. This is
the point at which the Phase 1 firewall stops being a design principle and starts being
load-bearing.

---

## Phase 3 — A market surface, not a market · **later**

### RWA spot markets

Outcome markets on real-world assets are a way of expressing a view. Spot markets on the
same assets are a way of holding one. Exchange OS supports both on shared infrastructure
with unified margin, so a position in an outcome market and a position in the underlying
can margin against each other rather than fragmenting the trader's capital.

### Broader capital inflows

External LP deposits into seeded markets, so market-making depth is not bounded by the
Weesh treasury. This requires the liquidity accounting in Phase 1 to be honest about
inventory risk — which is why that dashboard was built showing losses, not just deployment.

### Cross-venue composability

Strategies that compose across venues on Exchange OS, rather than only across markets
within the Weesh venue. This is the endpoint the whitepaper's ecosystem model points at:
liquidity and order flow that are shared rather than walled, with Weesh as one
market-creating participant among many.

---

## What Weesh is asking to be judged on

Not the size of this roadmap. The claim is narrower:

Weesh built the part that has to be right before any of the rest is worth building, and
built it so that the trust-critical boundaries are enforced by code rather than promised
in a document. The venue layer is simulated — clearly, deliberately, and only because
Exchange OS has published no integration surface yet ([why](./exchange-os-status.md)).
Everything above that boundary is real and tested.
