"use client";
// Small reusable building blocks. They are kept QUIET on purpose:
// the only bold thing on the page is the leash itself.
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { explorerTx, shortAddress } from "@/lib/leash";

// A page section: a heading, optional helper text, and content. No box around it;
// sections are separated by a thin line instead.
export function Section({ title, action, intro, children, className = "", tour }: {
  title: string; action?: ReactNode; intro?: ReactNode; children: ReactNode; className?: string; tour?: string;
}) {
  return (
    <section data-tour={tour} className={`border-t border-line pt-6 ${className}`}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-display text-xl font-bold tracking-tight text-fg">{title}</h2>
        {action}
      </div>
      {intro && <p className="mt-1 max-w-prose text-sm text-muted">{intro}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

// A button. primary = brass (one main action per area), quiet = outline.
export function Button({ variant = "primary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "quiet" | "danger";
}) {
  const colors = {
    primary: "bg-gradient-sol text-night hover:brightness-110",
    quiet: "border border-line text-fg hover:border-muted",
    danger: "border border-danger/60 text-fg hover:border-danger hover:bg-danger/10",
  }[variant];
  return (
    <button
      {...props}
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition-colors
        disabled:cursor-not-allowed disabled:opacity-40 ${colors} ${className}`}
    />
  );
}

// A text input with its label above it (sentence case, no all-caps).
export function Field({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="block">
      <span className="text-sm text-muted">{label}</span>
      <input
        {...props}
        className="mt-1 block h-11 w-full rounded-lg border border-line bg-panel px-3 font-mono text-sm text-fg
          placeholder:text-muted/60 focus:border-green focus:outline-none"
      />
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

// One "label ... value" line, used in the rules list.
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line/60 py-2.5 last:border-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="tabular text-right font-mono text-sm text-fg">{children}</dd>
    </div>
  );
}

// "View on explorer" link for a transaction.
export function TxLink({ signature, label }: { signature: string; label?: string }) {
  return (
    <a href={explorerTx(signature)} target="_blank" rel="noreferrer"
      className="font-mono text-xs text-green underline decoration-green/40 underline-offset-2 hover:decoration-green">
      {label ?? shortAddress(signature)} ↗
    </a>
  );
}

// An address in monospace, with a copy button.
export function Address({ value, short = false }: { value: string; short?: boolean }) {
  return (
    <span className="inline-flex max-w-full items-center gap-2">
      <span className="truncate font-mono text-xs text-fg" title={value}>{short ? shortAddress(value) : value}</span>
      <button type="button" onClick={() => navigator.clipboard?.writeText(value)}
        aria-label="Copy address"
        className="shrink-0 rounded px-1.5 text-xs text-muted underline underline-offset-2 hover:text-fg">
        copy
      </button>
    </span>
  );
}
