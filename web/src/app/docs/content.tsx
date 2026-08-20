import Link from "next/link";
import type { ReactNode } from "react";

export interface DocSection {
  id: string;
  label: string;
  title: string;
  body: ReactNode;
}

const P = ({ children }: { children: ReactNode }) => (
  <p className="m-0 mb-4 text-[15px] leading-[1.75] text-ink-muted">{children}</p>
);

const H = ({ children }: { children: ReactNode }) => (
  <h3 className="mb-2 mt-8 font-serif text-xl font-medium text-ink first:mt-0">{children}</h3>
);

const Table = ({ head, rows }: { head: string[]; rows: ReactNode[][] }) => (
  <div className="mb-5 overflow-x-auto">
    <table className="w-full min-w-[520px] border-collapse text-[13.5px]">
      <thead>
        <tr className="border-b border-divider text-left text-[11.5px] uppercase tracking-[0.06em] text-ink-faint">
          {head.map((h) => (
            <th key={h} className="py-3 pr-4 font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-divider last:border-0">
            {r.map((c, j) => (
              <td key={j} className="py-3 pr-4 align-top text-ink-muted">
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const DOC_SECTIONS: DocSection[] = [
  {
    id: "getting-started",
    label: "Getting started",
    title: "Getting started",
    body: (
      <>
        <P>
          Weesh is an outcome-markets engine. An AI agent watches a real-world data feed, writes a
          market with one unambiguous resolution rule, seeds it with market-making capital, and
          resolves it against an on-chain attestation that anyone can dispute before it pays.
        </P>
        <H>What you can do right now</H>
        <P>
          Browse <Link href="/markets">markets</Link>, open any one of them to see the exact rule
          it will settle against, and follow through to its{" "}
          <Link href="/agent">resolution record</Link> to see the feed value that decided it. Every
          number on those pages is read from the chain, not from a database mirror.
        </P>
        <H>The claim being made</H>
        <P>
          Not that AI can pick good markets — that an AI-created market can be one nobody has to
          trust the AI about. The resolution rule is committed before any collateral moves and
          cannot be edited afterwards; the outcome is derived on-chain from that committed rule
          rather than submitted by the agent; and settlement waits out a window in which anyone can
          challenge the reported feed value.
        </P>
      </>
    ),
  },
  {
    id: "how-resolution-works",
    label: "How resolution works",
    title: "How resolution works",
    body: (
      <>
        <P>
          Every market names exactly one feed, one comparator, one threshold, and one timestamp.
          That rule is written to <code className="font-mono text-[13px]">ResolutionAttestor</code>{" "}
          when the market is created — before its collateral pool exists — and there is no function
          anywhere in the contract that changes it afterwards.
        </P>
        <H>The agent reports an observation, not a verdict</H>
        <P>
          When the timestamp arrives, the resolution agent reads the named feed and submits the
          value it saw. It does not submit an outcome. The contract applies the comparator that was
          committed at creation and derives YES or NO itself. An agent that wanted to steer a market
          would have to misreport the price — which is a falsifiable claim about a public feed, and
          exactly what the challenge window exists to contest.
        </P>
        <H>The challenge window</H>
        <P>
          An attestation is not a settlement. It opens a window during which anyone can post a bond
          and dispute it. A single open dispute blocks finalization for the whole market, and
          therefore blocks every payout: a contested market stalls rather than settling wrongly.
          Once the window closes unchallenged, <em>anyone</em> can finalize it — settlement never
          waits on Weesh choosing to act.
        </P>
        <H>Exponent normalisation</H>
        <P>
          Feed values arrive as fixed-point integers with an exponent. The attestor rescales the
          attested value and the committed threshold to a common exponent before comparing them, so
          a feed that changes its precision cannot silently flip an outcome. A rescale that would
          overflow resolves the market Invalid rather than guessing.
        </P>
        <H>Invalid outcomes return capital</H>
        <P>
          If a market cannot be decided, both YES and NO redeem at half. That sums to exactly the
          collateral locked, so a void market unwinds at cost instead of stranding funds.
        </P>
      </>
    ),
  },
  {
    id: "how-liquidity-works",
    label: "How liquidity works",
    title: "How liquidity works",
    body: (
      <>
        <P>
          Weesh does not pay winners from a treasury. YES and NO shares are only ever created in
          matched pairs, and each pair is minted against exactly one unit of collateral locked in
          that market&rsquo;s pool.
        </P>
        <H>Why that matters</H>
        <P>
          Because every share traces back to locked collateral, the total claimable at settlement is
          exactly the collateral in the pool. A payout is a redistribution of what traders
          themselves posted. There is no path in the contract that can create an obligation larger
          than the pool&rsquo;s own balance — the invariant{" "}
          <code className="font-mono text-[13px]">held ≥ owed</code> is asserted after every
          state-changing call, and the test suite hammers it across long mixed trade sequences.
        </P>
        <H>Pricing</H>
        <P>
          Prices come from a constant-product market maker over the pool&rsquo;s YES and NO
          reserves. The marginal YES price is the NO reserve divided by the total, so the two prices
          always sum to exactly 1 — which is what lets you read them as probabilities. Buying a side
          drains it from the reserve and makes it dearer.
        </P>
        <H>The seed is inventory risk, not a subsidy</H>
        <P>
          The agent&rsquo;s <code className="font-mono text-[13px]">liquidity_seed</code> enters as
          LP funding. It buys YES and NO inventory at the pool&rsquo;s price and carries real
          market-maker risk: withdraw after the book has moved and you get back less cash than you
          put in, plus a residual directional position. The{" "}
          <Link href="/liquidity">liquidity dashboard</Link> shows that as a P&amp;L rather than as
          a deployment figure, because a market maker that only ever reports capital deployed is
          hiding the interesting half.
        </P>
      </>
    ),
  },
  {
    id: "exchange-os",
    label: "Exchange OS",
    title: "Exchange OS",
    body: (
      <>
        <P>
          <strong className="font-semibold text-ink">
            The venue layer in this build is simulated, and that was a verification result rather
            than a shortcut.
          </strong>
        </P>
        <Table
          head={["What was checked", "Result"]}
          rows={[
            ["X Layer developer docs → contracts", "No contract addresses published at all, mainnet or testnet."],
            [
              "Exchange OS whitepaper v1.0 (May 2026)",
              "Explicitly places contract interfaces and schemas out of scope, holding them in a non-public Exchange OS Protocol Specification.",
            ],
            ["OKX Learn / launch coverage", "Staged rollout. The first venue is OKX's own simulated World Cup market. No public testnet date."],
            ["Public SDK, spec, or GitHub org for XIP-Exchange OS", "None found."],
          ]}
        />
        <P>
          There is no integration surface to build against. Guessing at function selectors would
          have produced a demo that looked more integrated while being strictly less honest, so the
          boundary is isolated behind a single interface,{" "}
          <code className="font-mono text-[13px]">IExchangeOSVenue</code>, and the mock behind it
          implements only mechanics the whitepaper actually documents.
        </P>
        <H>What the mock is faithful to</H>
        <Table
          head={["Mechanic", "Source"]}
          rows={[
            ["Stake OKB before creating a venue or listing", "Whitepaper §3.4, Venue Creation"],
            ["One stake unlocks spot, perps and outcome markets", "Flexible Staking Mechanism"],
            ["Base Slots, with a hard cap and auction overflow", "Slots and Listings"],
            ["Unified margin — the same capital moves across markets", "Abstract, §1.2"],
            ["Deployer chooses the oracle; outcomes resolved by third parties", "Oracle section"],
            ["Deployer stake is slashable for misconduct", "Slashing"],
          ]}
        />
        <H>What it deliberately does not invent</H>
        <P>
          Anything the whitepaper marks out of scope: exact function selectors, wire formats,
          margin-ratio and oracle-deviation numbers, leverage caps, slashing percentages, and slot
          auction mechanics. Where a number was needed to make the mock run it is a named constant
          flagged <code className="font-mono text-[13px]">UNVERIFIED</code> in the contract source,
          never a value implied to be real. Listing past Base Slot capacity reverts rather than
          silently inventing an auction.
        </P>
        <H>How you can tell</H>
        <P>
          The mock&rsquo;s <code className="font-mono text-[13px]">isSimulated()</code> returns
          true, and the banner at the top of this site reads that flag. When real Exchange OS
          contracts ship and an adapter replaces the mock, the flag flips and the banner disappears
          on its own — there is no second copy of the claim to remember to update.
        </P>
        <H>Chain-agnostic vs Exchange OS-native</H>
        <Table
          head={["Layer", "Depends on Exchange OS?"]}
          rows={[
            ["AI structuring and refusal logic", "No — portable to any chain"],
            ["Resolution attestation and challenge window", "No — plain EVM"],
            ["Fully-collateralized outcome pools", "No — plain EVM"],
            ["Permissionless venue deployment", "Yes"],
            ["Unified margin across every market", "Yes — this is the capital-efficiency claim"],
            ["Shared liquidity between venues", "Yes"],
          ]}
        />
      </>
    ),
  },
  {
    id: "oracle-sources",
    label: "Oracle sources",
    title: "Oracle sources",
    body: (
      <>
        <P>
          Feeds are allowlisted, never chosen freely by the model. An agent that could name any feed
          id could name one that does not exist or one whose semantics it misunderstood, so the
          structuring agent may only reference entries in this table — and the validator rejects a
          spec naming anything outside it.
        </P>
        <Table
          head={["Feed", "Source", "Notes"]}
          rows={[
            [
              <code key="a" className="font-mono text-[13px]">pyth:AAPLX/USD</code>,
              "Pyth (Hermes)",
              "Apple xStock / US Dollar. Publishes continuously, so a resolution timestamp cannot land in a closed-market gap — unlike the underlying equity feed.",
            ],
            ["Centrifuge pool data", "Planned", "RWA credit. Not wired in this build."],
            ["Chainlink", "Planned fallback", "Not wired in this build."],
          ]}
        />
        <H>Feed health gates listing</H>
        <P>
          Before a market is listed, the validator checks the live feed itself. A publisher
          confidence band wider than 0.5% of price, or a feed that last published more than five
          minutes ago, forces human review rather than an automatic listing. Those checks run
          against the feed at structuring time, not against what the model asserted about it.
        </P>
      </>
    ),
  },
  {
    id: "roadmap",
    label: "Roadmap",
    title: "Roadmap",
    body: (
      <>
        <P>
          Only Phase 1 is built. Phases 2 and 3 are written here as intent, and nothing in them is
          scaffolded in the repository — a roadmap that reads like a changelog is how demos start
          overclaiming.
        </P>

        <div className="mb-4 rounded-[14px] border-l-4 border-l-accent bg-surface p-5">
          <div className="mb-1 text-[11px] uppercase tracking-[0.06em] text-accent">
            Phase 1 · live now
          </div>
          <h4 className="m-0 mb-2 font-serif text-lg">The outcome-markets engine</h4>
          <P>
            An agent that structures markets on real RWA feeds and refuses the ones it cannot make
            unambiguous. Fully-collateralized pools, an on-chain human-review gate, attestation with
            a challenge window, and seed liquidity that carries genuine inventory risk.
          </P>
          <P>
            The trust-critical boundaries are enforced by code: registration and attestation are
            separate roles on separate keys, the pool can only read the attestor, and the factory
            never holds an LP position.
          </P>
        </div>

        <div className="mb-4 rounded-[14px] bg-surface p-5">
          <div className="mb-1 text-[11px] uppercase tracking-[0.06em] text-ink-faint">
            Phase 2 · next
          </div>
          <h4 className="m-0 mb-2 font-serif text-lg">Agents as market participants</h4>
          <P>
            <strong className="text-ink">Strategy Tokens</strong> — a tokenized wrapper around an
            agent&rsquo;s strategy, so holders get exposure without running the agent and operators
            get capital without custody of it.
          </P>
          <P>
            <strong className="text-ink">Performance Shares</strong> — instruments tracking a
            specific agent&rsquo;s realized performance. A Strategy Token is a claim on a
            strategy&rsquo;s capital; a Performance Share is a claim on its results, which only
            makes sense once track records are verifiable.
          </P>
          <P>
            <strong className="text-ink">Agent identity and reputation registry</strong> — on-chain
            identity with a record assembled from settled outcomes: markets structured, disputes
            raised, disputes upheld. Reputation that is expensive to fake.
          </P>
          <P>
            <strong className="text-ink">Trading API and SDK</strong> — third-party agents trading
            Weesh markets with isolated collateral sub-accounts. This is the point at which the
            Phase 1 firewall stops being a design principle and becomes load-bearing.
          </P>
        </div>

        <div className="mb-4 rounded-[14px] bg-surface p-5">
          <div className="mb-1 text-[11px] uppercase tracking-[0.06em] text-ink-faint">
            Phase 3 · later
          </div>
          <h4 className="m-0 mb-2 font-serif text-lg">A market surface, not a market</h4>
          <P>
            RWA spot markets margining against outcome positions through unified margin; external LP
            deposits so depth is not bounded by the Weesh treasury; and strategies composing across
            venues rather than only across markets within this one.
          </P>
        </div>

        <H>What we are asking to be judged on</H>
        <P>
          Not the size of this roadmap. Weesh built the part that has to be right before any of the
          rest is worth building, and built it so the trust-critical boundaries are enforced by code
          rather than promised in a document.
        </P>
      </>
    ),
  },
  {
    id: "faq",
    label: "FAQ",
    title: "FAQ",
    body: (
      <>
        <H>Is this real money?</H>
        <P>
          No. This is a testnet build using a wrapped test token as collateral. On X Layer, OKB is
          the native gas token rather than an ERC20, so markets settle in a wrapped stand-in.
        </P>
        <H>Can the agent create a market that cannot be resolved?</H>
        <P>
          It can propose one; it cannot list one. Specs naming a feed outside the allowlist, resolving
          in the past, giving less than thirty minutes of trading, or phrased with un-resolvable
          language are refused outright. Softer problems — a wide confidence band, a stale feed, a
          threshold within a whisker of spot — force human review instead. The validator can only
          ever make a market more restricted than the model asked for; it can turn review on but
          never off.
        </P>
        <H>What stops Weesh resolving a market in its own favour?</H>
        <P>
          Structurally, several things. The key that registers a market&rsquo;s rule and the key that
          attests its outcome are different roles on different keys. The pool holding the collateral
          can only call a read-only function on the attestor and has no way to write to it. The
          attestor holds no reference to any pool and cannot read pool state. And the service holding
          every LP position — the one with money riding on results — can neither register a spec nor
          attest an outcome.
        </P>
        <H>What happens if the agent gets it wrong anyway?</H>
        <P>
          Anyone can challenge an attestation during its window by posting a bond. An open challenge
          blocks finalization, and therefore blocks all payouts, until it is adjudicated. Upholding a
          challenge voids the attestation entirely and the market returns to needing a fresh read.
        </P>
        <H>Why is the venue layer simulated?</H>
        <P>
          Because Exchange OS has published no contract addresses and no integration spec — the
          whitepaper explicitly holds its interfaces in a non-public document. See{" "}
          <Link href="/docs?section=exchange-os">Exchange OS</Link> for the full verification record.
        </P>
        <H>Who adjudicates challenges today?</H>
        <P>
          A contract owner key, and we would rather say so plainly than dress it up. Decentralising
          adjudication is Phase 2 work and is described as such in the roadmap rather than pretended
          at here.
        </P>
      </>
    ),
  },
];
