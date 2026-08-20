# Submission notes — OKX Web3 Developer Challenge

Working material for the submission form and pitch. Not part of the product docs.

**Deadline: 21 Aug 2026, 23:59 UTC.**

---

## One-line description

Weesh is an agent-native capital markets platform on OKX Exchange OS. The module shipping
now is an AI outcome-markets engine: it watches real RWA data feeds, structures markets with
unambiguous resolution rules, seeds them with capital that takes real inventory risk, and
resolves them via on-chain attestation with a challenge window.

## The claim we want judged

> An AI agent can create a market that nobody has to trust the agent about.

Deliberately narrow. Not "AI picks good markets" — that is unfalsifiable in a weekend. The
claim here is checkable by a stranger: the feed is named, the timestamp is fixed, both were
committed on-chain before anyone could take a position, and the outcome is derived by the
contract from the committed rule rather than submitted by the agent.

## What makes it defensible

| Claim | How it is enforced |
|---|---|
| Payouts can never exceed collateral | Shares mint only in matched pairs against locked collateral. `collateralHeld >= backing + fees` is asserted after every state-changing call. |
| `human_review_required` gates something | `deployMarket` reverts with `AwaitingHumanReview`. Not a disabled button. |
| One feed, one timestamp, one rule | Spec is committed before the pool exists and has no setter. |
| The agent cannot pick the outcome | It reports a feed value; `ResolutionAttestor` applies the committed comparator itself. |
| Nothing settles unchallenged | Attestation opens a challenge window; one open dispute blocks all payouts. Anyone can finalize once it closes. |
| Resolution and market-making are separate | Different on-chain roles, different keys. The pool can only *read* the attestor. `MarketFactory` never holds an LP position. |
| Capital is genuinely shared | Two markets draw from one unified-margin balance; unwinding returns capital for reuse. Tested. |

52 tests: 29 on the contracts, 23 on the agent's validation layer.

## The honest part

The Exchange OS venue layer is **simulated**, and that was a verification result rather
than a shortcut. As of 2026-08-19: X Layer's docs publish no contract addresses at all,
the Exchange OS whitepaper explicitly places contract interfaces and schemas out of scope
in a non-public Protocol Specification, rollout is staged with OKX's own World Cup market
first, and no public SDK or spec exists.

There was no integration surface to build against. Guessing at function selectors would
have made the demo *look* more integrated while being strictly less honest. So:

- the boundary is isolated behind one interface, `IExchangeOSVenue`
- the mock implements only mechanics the whitepaper documents (stake-before-deploy, Base
  Slots, unified margin, deployer-chosen oracles, slashing)
- every invented number is flagged `UNVERIFIED` in the contract source
- `isSimulated()` returns true and the UI banner reads that flag, so it cannot go stale

Full record with re-check triggers: [`exchange-os-status.md`](./exchange-os-status.md).

We would rather be marked down for a simulated venue layer than for a fake integration.

## Links to include

- Repo: https://github.com/ezekiel6262/Weesh
- Live site: _fill in after Vercel deploy_
- X Layer testnet contracts: _fill in from `contracts/deployments/xlayerTestnet.json`_
- X Layer mainnet contracts: _fill in from `contracts/deployments/xlayer.json`_
- Exchange OS verification record: `docs-content/exchange-os-status.md`
- Roadmap: `docs-content/roadmap.md`

## Demo path for a judge (2 minutes)

1. **Home** — the four-step loop, live markets strip.
2. **Markets** — note the card held for human review, and the always-present "forming" card.
3. **Market detail** — the committed resolution rule, and the collateral explainer.
4. **Resolution record** — the attested feed value, derived outcome, challenge window state.
5. **Agent activity** — expand the *refused* entry. That is the one worth reading: the agent
   declining to create a market, with its reasoning in plain language.
6. **Liquidity** — capital deployed vs available out of one shared margin balance, and the
   seed shown as a P&L rather than a marketing number.
7. **Docs → Exchange OS** — the verification table for why the venue layer is simulated.

## Draft X post

> Weesh: an AI agent that creates outcome markets on real RWA data — and resolves them so
> you don't have to trust the agent.
>
> One named feed. One fixed timestamp. Committed on-chain before anyone can trade it. The
> contract derives the outcome itself; the agent only reports what the feed said.
>
> Every share is fully collateralized — payouts redistribute posted collateral, never a
> treasury. Markets the agent isn't sure about are blocked on-chain until a human approves
> them.
>
> Built on @XLayerOfficial for the OKX Web3 Developer Challenge. The Exchange OS venue layer
> is simulated and labelled as such — no addresses or integration spec are published yet, and
> we'd rather ship an honest mock than a fake integration.
>
> Code: github.com/ezekiel6262/Weesh

Mention **@XLayerOfficial**. Post from the dedicated Weesh X account.

## Grant framing

- **AI-RWA Liquidity Grant** — the engine creates continuously-growing RWA-referenced market
  surface from feeds, with seed capital recycled through unified margin rather than siloed.
  The long-tail argument is the volume path: a human-curated venue caps out at dozens of
  markets, an agent-created one does not.
- **Launch Grant / volume path** — Phase 2 opens the venue to third-party agents through a
  trading API with isolated collateral sub-accounts. The firewall that makes that safe is
  already built, which is the point of having built it before anything needed it.

## Pre-submission checklist

- [ ] `cd contracts && npx hardhat test` — 29 passing
- [ ] `cd agent && npm test` — 23 passing
- [ ] `cd web && npm run build` — clean
- [ ] Deployed to X Layer **testnet**, addresses in the address book
- [ ] Deployed to X Layer **mainnet**
- [ ] Web app deployed, reading the live address book (banner shows live data, not preview)
- [ ] Four distinct role keys set — no collapse warning from the deploy script
- [ ] X post published, @XLayerOfficial mentioned
- [ ] Google Form submitted before 21 Aug 23:59 UTC
