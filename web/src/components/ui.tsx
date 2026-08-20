import Link from "next/link";
import type { ReactNode } from "react";

export function Wrap({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`mx-auto w-full max-w-[1160px] px-5 sm:px-8 lg:px-16 ${className}`}>
      {children}
    </div>
  );
}

export function Card({
  children,
  className = "",
  hatch = false,
  settled = false,
}: {
  children: ReactNode;
  className?: string;
  hatch?: boolean;
  settled?: boolean;
}) {
  return (
    <div
      className={`rounded-[14px] p-5 ${hatch ? "weesh-hatch" : "bg-surface"} ${
        settled ? "weesh-settled" : ""
      } ${className}`}
      style={hatch ? undefined : { boxShadow: "var(--shadow-card)" }}
    >
      {children}
    </div>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex self-start rounded-xl bg-accent-soft px-2.5 py-1 text-[11px] text-accent">
      {children}
    </span>
  );
}

export function Badge({
  children,
  tone = "accent",
}: {
  children: ReactNode;
  tone?: "accent" | "yes" | "no" | "faint";
}) {
  const tones = {
    accent: "bg-accent-soft text-accent",
    yes: "bg-[#e4efe9] text-yes",
    no: "bg-[#f6e3e0] text-no",
    faint: "bg-[#efe9df] text-ink-faint",
  };
  return (
    <span
      className={`inline-flex items-center rounded-xl px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

/** The odds bar. Grows in on mount; the two widths always total 100. */
export function OddsBar({ yes, no }: { yes: number; no: number }) {
  return (
    <div className="flex h-1.5 overflow-hidden rounded-[3px] bg-divider">
      <span className="weesh-bar-fill bg-yes" style={{ width: `${yes}%` }} />
      <span className="weesh-bar-fill bg-no" style={{ width: `${no}%` }} />
    </div>
  );
}

export function H1({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <h1
      className={`font-serif text-[clamp(34px,5.2vw,58px)] font-medium leading-[1.1] ${className}`}
    >
      {children}
    </h1>
  );
}

export function H2({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <h2 className={`font-serif text-[26px] font-medium ${className}`}>{children}</h2>;
}

export function Section({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`border-t border-divider py-12 ${className}`}>{children}</section>;
}

export function Btn({
  children,
  href,
  variant = "primary",
  onClick,
  disabled,
  type = "button",
  className = "",
}: {
  children: ReactNode;
  href?: string;
  variant?: "primary" | "secondary";
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
}) {
  const base =
    "inline-flex items-center justify-center rounded-3xl px-5 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-45";
  const styles =
    variant === "primary"
      ? "bg-accent text-bg hover:opacity-90"
      : "border border-divider bg-surface text-ink hover:border-accent";

  if (href && !disabled) {
    return (
      <Link href={href} className={`${base} ${styles} ${className}`}>
        {children}
      </Link>
    );
  }
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={`${base} ${styles} ${className}`}>
      {children}
    </button>
  );
}

export function Mono({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`font-mono ${className}`}>{children}</span>;
}

/** Row of label/value used across the resolution and market pages. */
export function DataRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-divider py-3 last:border-0">
      <span className="text-[13px] text-ink-muted">{label}</span>
      <span className="font-mono text-[13px] text-ink">{children}</span>
    </div>
  );
}

export function StatCard({
  label,
  value,
  tone,
  caption,
}: {
  label: string;
  value: string;
  tone?: "yes" | "no";
  caption?: string;
}) {
  const color = tone === "yes" ? "text-yes" : tone === "no" ? "text-no" : "text-ink";
  return (
    <Card>
      <div className="text-[11.5px] uppercase tracking-[0.06em] text-ink-faint">{label}</div>
      <div className={`mt-2 font-serif text-[30px] leading-none ${color}`}>{value}</div>
      {caption && <div className="mt-2 text-[12.5px] leading-relaxed text-ink-faint">{caption}</div>}
    </Card>
  );
}

export function formatCountdown(unixSeconds: number): string {
  const delta = unixSeconds - Math.floor(Date.now() / 1000);
  if (delta <= 0) return "due";
  const d = Math.floor(delta / 86400);
  const h = Math.floor((delta % 86400) / 3600);
  const m = Math.floor((delta % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function formatAgo(unixSeconds: number): string {
  const delta = Math.floor(Date.now() / 1000) - unixSeconds;
  if (delta < 60) return "just now";
  const m = Math.floor(delta / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
