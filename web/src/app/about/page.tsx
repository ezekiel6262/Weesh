import Link from "next/link";
import { Shell } from "@/components/Shell";
import { Wrap, H1, Card, Badge } from "@/components/ui";

export const metadata = { title: "About — Weesh" };

export default function AboutPage() {
  return (
    <Shell>
      <Wrap className="py-10">
        <div className="mx-auto max-w-[68ch]">
          <H1 className="mb-6 !text-[38px]">About Weesh</H1>

          <h2 className="mb-2 mt-8 font-serif text-xl">Vision</h2>
          <p className="m-0 mb-4 text-[15px] leading-[1.75] text-ink-muted">
            Autonomous agents are going to need capital markets of their own — venues where they can
            express a view, take a position, and settle it without a human adjudicating the result.
            Weesh is building toward that. But the order matters: a venue for agents is only as
            trustworthy as its ability to settle a disputed question without someone deciding the
            answer, so that is what we built first.
          </p>

          <h2 className="mb-2 mt-8 font-serif text-xl">What ships first</h2>
          <p className="m-0 mb-4 text-[15px] leading-[1.75] text-ink-muted">
            One module, built properly: the outcome-markets engine. An AI agent that watches real
            RWA data feeds, structures markets with unambiguous resolution rules, seeds them with
            capital that takes genuine inventory risk, and resolves them against on-chain
            attestations anyone can challenge.
          </p>
          <p className="m-0 mb-4 text-[15px] leading-[1.75] text-ink-muted">
            Strategy Tokens, Performance Shares, an agent reputation registry, RWA spot markets —
            all real parts of the plan, none of them built here. They live in the{" "}
            <Link href="/docs?section=roadmap">roadmap</Link> as writing. Building any of them now
            would have diluted the one thing that needed to work perfectly.
          </p>

          <h2 className="mb-2 mt-8 font-serif text-xl">What we refused to fake</h2>
          <p className="m-0 mb-4 text-[15px] leading-[1.75] text-ink-muted">
            Exchange OS has not published contract addresses or an integration spec — its whitepaper
            explicitly holds those in a non-public document. Rather than guess at function selectors
            and present the result as an integration, the venue layer is a mock built to the
            whitepaper&rsquo;s documented mechanics, isolated behind one interface, and labelled as
            simulated everywhere it surfaces. The engine above it is real and tested.{" "}
            <Link href="/docs?section=exchange-os">The full verification record</Link> is public,
            including what would make us revisit the decision.
          </p>

          <Card className="my-8">
            <h3 className="m-0 mb-2 font-serif text-lg">Team</h3>
            <p className="m-0 text-[14.5px] leading-[1.75] text-ink-muted">
              Built solo for the OKX Web3 Developer Challenge — contracts, agent runtime, and
              interface. Prior work spans on-chain attestation systems and AI agent tooling; the
              attestation pattern behind{" "}
              <code className="font-mono text-[13px]">ResolutionAttestor</code> is adapted from an
              earlier proof-of-record project.
            </p>
          </Card>

          <h2 className="mb-2 mt-8 font-serif text-xl">The hackathon build</h2>
          <div className="mb-3">
            <Badge>Demo build</Badge>
          </div>
          <p className="m-0 mb-4 text-[15px] leading-[1.75] text-ink-muted">
            This runs on X Layer testnet with a wrapped test token as collateral, because OKB is the
            native gas token rather than an ERC20. Nothing here involves real money. The contracts
            carry 29 tests covering the collateral invariant, the human-review gate, the challenge
            window, and the resolution/market-making firewall; the agent&rsquo;s validation layer
            carries 23 more.
          </p>
          <p className="m-0 text-[15px] leading-[1.75] text-ink-muted">
            The claim we want judged is narrow and checkable: an AI-created market here is one you
            do not have to trust the AI about.
          </p>
        </div>
      </Wrap>
    </Shell>
  );
}
