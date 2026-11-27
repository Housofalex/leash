"use client";
// Small reusable building blocks. They are kept QUIET on purpose:
// the only bold thing on the page is the leash itself.
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { explorerTx, shortAddress } from "@/lib/leash";

// A page section: a heading, optional helper text, and content. No box around it;
// sections are separated by a thin line instead.
export function Section({ title, action, intro, children, className = "" }: {
  title: string; action?: ReactNode; intro?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`border-t border-line pt-6 ${className}`}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-display text-xl font-bold tracking-tight text-bone">{title}</h2>
        {action}
      </div>
      {intro && <p className="mt-1 max-w-prose text-sm text-stone">{intro}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

// Old name kept so nothing breaks: a Card is now just a Section.
export function Card({ title, subtitle, children, className = "" }: {
  title?: string; subtitle?: string; children: ReactNode; className?: string;
}) {
  return <Section title={title ?? ""} intro={subtitle} className={className}>{children}</Section>;
}

// A button. primary = brass (one main action per area), quiet = outline.
export function Button({ variant = "primary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "quiet" | "secondary" | "danger";
}) {
  const colors = {
    primary: "bg-brass text-ink hover:bg-[#e6b65b]",
    quiet: "border border-line text-bone hover:border-stone",
    secondary: "border border-line text-bone hover:border-stone",
    danger: "border border-signal/60 text-bone hover:border-signal hover:bg-signal/10",
  }[variant];
  return (
    <button
      {...props}
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors
        disabled:cursor-not-allowed disabled:opacity-40 ${colors} ${className}`}
    />
  );
}

// A text input with its label above it (sentence case, no all-caps).
export function Field({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="block">
      <span className="text-sm text-stone">{label}</span>
      <input
        {...props}
        className="mt-1 block h-11 w-full rounded-lg border border-line bg-soot px-3 font-mono text-sm text-bone
          placeholder:text-stone/60 focus:border-brass focus:outline-none"
      />
      {hint && <span className="mt-1 block text-xs text-stone">{hint}</span>}
    </label>
  );
}

// One "label ... value" line, used in the rules list.
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line/60 py-2.5 last:border-0">
      <dt className="text-sm text-stone">{label}</dt>
      <dd className="tabular text-right font-mono text-sm text-bone">{children}</dd>
    </div>
  );
}

// Old name kept: a small stat (label + value).
export function Stat({ label, value }: { label: string; value: ReactNode; tone?: string }) {
  return <Row label={label}>{value}</Row>;
}

// "View on explorer" link for a transaction.
export function TxLink({ signature, label }: { signature: string; label?: string }) {
  return (
    <a href={explorerTx(signature)} target="_blank" rel="noreferrer"
      className="font-mono text-xs text-brass underline decoration-brass/40 underline-offset-2 hover:decoration-brass">
      {label ?? shortAddress(signature)} ↗
    </a>
  );
}

// An address in monospace, with a copy button.
export function Address({ value, short = false }: { value: string; short?: boolean }) {
  return (
    <span className="inline-flex max-w-full items-center gap-2">
      <span className="truncate font-mono text-xs text-bone" title={value}>{short ? shortAddress(value) : value}</span>
      <button type="button" onClick={() => navigator.clipboard?.writeText(value)}
        aria-label="Copy address"
        className="shrink-0 rounded px-1.5 text-xs text-stone underline underline-offset-2 hover:text-bone">
        copy
      </button>
    </span>
  );
}
