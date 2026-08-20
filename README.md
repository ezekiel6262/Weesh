# Weesh

**An AI engine that creates, seeds, and transparently resolves outcome markets on
real-world data — built on OKX Exchange OS (X Layer).**

Submission for the OKX Web3 Developer Challenge.

---

## What this is

Weesh is an agent-native capital markets platform. The module built here is its first
one: an **outcome-markets engine** that watches real RWA data feeds, structures markets
with unambiguous resolution rules, deploys them, seeds them with market-making capital,
and resolves them via on-chain attestation with a challenge window.

The narrow claim this build is making:

> An AI agent can create a market that nobody has to trust it about.

Everything here serves that. Strategy Tokens, Performance Shares, an agent reputation
registry, RWA spot markets — all real parts of the Weesh vision, none of them built here.
They live in [`docs-content/roadmap.md`](docs-content/roadmap.md) as writing, not as
scaffolding.

## Honest status: the venue layer is simulated

Weesh's engine is real. The Exchange OS venue layer it deploys onto is **mocked against
the documented whitepaper spec**, and every affected surface says so.

This was a verification result, not a shortcut. As of 2026-08-19:

- X Layer's developer docs publish **no contract addresses at all**, testnet or mainnet.
- The Exchange OS whitepaper (v1.0, May 2026) **explicitly places contract interfaces and
  schemas out of scope**, holding them in a non-public Exchange OS Protocol Specification.
- Rollout is staged; the first venue is OKX's own simulated World Cup market.
- No public SDK, spec, or GitHub org exists for XIP-Exchange OS.

There is no integration surface to build against. Guessing at function selectors would
have produced a demo that *looked* more integrated while being strictly less honest. So
the boundary is isolated behind [`IExchangeOSVenue`](contracts/src/interfaces/IExchangeOSVenue.sol),
the mock implements only mechanics the whitepaper actually documents, every invented
number is marked `UNVERIFIED` in source, and `isSimulated()` returns `true` so the UI
labels itself automatically. When real contracts ship, one adapter swaps in.

Full verification record and re-check triggers:
[`docs-content/exchange-os-status.md`](docs-content/exchange-os-status.md).

## The parts that are load-bearing

**Fully-collateralized pools.** Weesh does not pay winners from a treasury. YES and NO
shares are minted only in matched pairs against locked collateral, so a payout is a
redistribution of what traders themselves posted. The invariant
`collateralHeld >= backing + fees` is asserted after every state-changing call, and the
test suite hammers it across long mixed trade sequences.

**`human_review_required` is a revert, not a banner.** A market the agent flags cannot be
listed until a reviewer key approves it. Tested.

**One feed, one timestamp, one rule.** A market's resolution spec is committed on-chain
before its pool exists and can never be edited. The attestor derives the outcome from the
committed comparator itself — the agent reports an observation, the chain draws the
conclusion.

**Challenge window before settlement.** An attestation sits contestable before collateral
moves. Anyone can challenge; an open challenge blocks finalization and therefore blocks
every payout. Anyone can finalize once the window closes, so settlement never waits on
Weesh choosing to act.

**Resolution and market-making are separated structurally.** `OutcomePool` holds a
read-only oracle reference and can call exactly one `view` function. The attestor knows
nothing about pools. Registration and attestation are different roles held by different
keys. `MarketFactory` never holds an LP position. There is no third-party trading API yet
— the boundary exists now precisely because retrofitting it later would be far riskier.

**Unified margin, actually used.** Seed capital lives in one shared Exchange OS margin
balance and is allocated per market on demand, then recycled when positions unwind.
Tested: two markets drawing from one pot, and capital freed for reuse on exit.

## Repository layout

```
weesh/
  contracts/          Solidity + Hardhat
    src/
      MarketFactory.sol        proposal → human-review gate → listing → pool → seed
      ResolutionAttestor.sol   spec commitment, attestation, challenge window
      OutcomePool.sol          fully-collateralized YES/NO pool (CPMM)
      interfaces/              IExchangeOSVenue, IResolutionOracle  ← the two boundaries
      mocks/                   MockExchangeOSVenue [SIMULATED], MockERC20
    test/                      29 tests
    script/deploy.ts
  agent/              Structuring + Resolution services (separate processes)
  web/                Next.js app
  docs-content/
    roadmap.md               Phase 1/2/3 — the vision, as writing
    exchange-os-status.md    why the venue layer is simulated
```

## Running it

Tests first — they are the argument, not decoration:

```bash
cd contracts && npm install && npx hardhat test
```

```bash
cd agent && npm install && npm test
```

### The full loop, locally

Terminal 1:

```bash
cd contracts && npx hardhat node
```

Terminal 2 — deploy with four distinct role keys, then run the three services:

```bash
cd contracts && npm run deploy:local
```

```bash
cd agent && npm run structure:fixture -- --minutes 45
```

```bash
cd agent && npm run liquidity
```

```bash
cd agent && npm run resolve
```

`structure:fixture` is **not** the agent — it lists a market from a deterministic spec so
the on-chain path can be exercised without an Anthropic API key. It runs the real feed
read, the real validator, and the same `listMarket` code the agent uses; the spec document
it writes records `model: "fixture"` so a fixture market can never be mistaken for an
agent-created one. Two flags exercise the interesting paths:

```bash
npm run structure:fixture -- --review
```

```bash
npm run structure:fixture -- --refuse
```

The first is held for human review and cannot be deployed until a reviewer key approves
it. The second is refused outright and never reaches the chain.

For the real agent, set `ANTHROPIC_API_KEY` and run `npm run structure`.

### Deploying

```bash
cp .env.example .env && cd contracts && npm run deploy:testnet
```

`deploy.ts` writes an address book to `contracts/deployments/<network>.json` and mirrors it
into the web app as `active.json`, so the frontend and agent services read one source of
truth. The web app reads that file to decide whether to show live chain data or clearly
badged preview rows.

Set `STRUCTURER_ADDRESS`, `RESOLVER_ADDRESS`, `REVIEWER_ADDRESS` and `LIQUIDITY_ADDRESS`
to four distinct keys. The firewall is structural in the contracts, but it only holds
operationally if these are different signers — the deploy script warns when they collapse.

### The web app

```bash
cd web && npm install && npm run dev
```

## License

MIT.
