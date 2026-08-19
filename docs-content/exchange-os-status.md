# Exchange OS integration status — verification record

**Verified:** 2026-08-19
**Verdict: Branch 4 — build against a mock `IExchangeOSVenue` matching the documented whitepaper spec, labeled "simulated pending external deployment window."**

This is the Section 2 gate from the build brief. It must be re-checked before any change
that assumes real Exchange OS calls.

## What was checked

| # | Check | Result |
|---|---|---|
| 1 | X Layer developer docs → contracts page | **No contract addresses published at all**, mainnet or testnet. No mention of Exchange OS, venue factory, or the staking contract. |
| 2 | Exchange OS whitepaper (v1.0, May 2026) | Explicitly places the integration surface out of scope — see quote below. |
| 3 | OKX Learn "Introducing Exchange OS" | Rollout is staged. First venue is **OKX's own** simulated 2026 World Cup outcome market (June 2026). No public testnet date, no permissionless-launch date. |
| 4 | Search for a public spec / SDK / GitHub org for XIP-Exchange OS | Nothing found. Coverage is announcement-level only. |

The whitepaper's scope note is the decisive evidence. It states that contract interfaces
and schemas are out of scope for that document and are instead maintained in the separate
**Exchange OS Protocol Specification** — a document that is not publicly available.

Secondary signal: press coverage of the launch referenced open market deployment as a
**2026 Q3** target. Today is 2026-08-19. That is within Q3, but nothing published confirms
the window has actually opened, and no addresses exist to call even if it had.

## Conclusion

There is no verifiable way for an external builder to deploy an Exchange OS venue today —
not because deployment is known to be closed, but because **no integration surface has been
published**. Architecting around imagined function signatures would be guesswork dressed as
integration, and the resulting demo would be strictly less honest than a labeled simulation.

So: build against a mock, and be loud about it.

## What the mock is faithful to

`IExchangeOSVenue` encodes only mechanics the whitepaper actually documents, so the swap to
real contracts is a one-implementation change rather than a redesign:

- **Stake before deploy.** "A deployer must first stake OKB in the X Layer Staking Contract
  before creating a venue or listing instruments." Venue creation reverts without stake.
- **One stake, many instrument types.** The flexible staking model unlocks spot, perps, and
  outcome markets from a single stake.
- **Base Slots.** Each venue gets a free listing allocation sized to its instrument types;
  listings beyond it require a Slot Auction. The mock enforces Base Slot capacity and
  rejects overflow rather than silently allowing unlimited listings.
- **Unified margin.** Accounts, balances, and margin are unified at the protocol layer; the
  same capital moves across every market. This is what `OutcomePool` draws seed collateral
  against, and it is the capital-efficiency claim in the pitch.
- **Deployer-chosen oracles.** The protocol does not prescribe data sources. Outcome markets
  specifically "do not depend on continuous price feeds; event outcomes are resolved by
  designated third-party oracle providers" — which is precisely the `ResolutionAttestor` role.
- **Slashing.** Deployer stake is an economic guarantee; misconduct is slashable under
  pre-published objective rules.

## What the mock deliberately does NOT invent

Anything the whitepaper marks as out of scope: exact function selectors, wire-format schemas,
margin-ratio and oracle-deviation numbers, leverage caps, slashing percentages, and slot
auction mechanics. Where a number was needed to make the mock run, it is a named constant
flagged `UNVERIFIED` in the contract source, not a value implied to be real.

## Re-check triggers

Revisit this decision if any of these appear: published Exchange OS contract addresses on
X Layer testnet or mainnet; a public Exchange OS Protocol Specification; an XIP-Exchange OS
SDK or GitHub org; or direct confirmation from OKX/X Layer developer channels that external
venue deployment is open.

## How this surfaces to users

Not buried. The simulation boundary is stated in the UI (Docs → Exchange OS), in the contract
source, and in the README. The demo claim is "our engine is real and the venue layer is
mocked to a documented spec," never "we deployed on Exchange OS."

## Sources

- [Exchange OS whitepaper v1.0 (PDF)](https://web3.okx.com/whitepaper/okx-exchange-os.pdf)
- [Introducing Exchange OS — OKX Learn](https://www.okx.com/en-us/learn/exchange-os)
- [X Layer docs — contracts](https://web3.okx.com/xlayer/docs/developer/build-on-xlayer/contracts)
- [The Block — X Layer launches Exchange OS](https://www.theblock.co/post/402505/okx-x-layer-exchange-os)
