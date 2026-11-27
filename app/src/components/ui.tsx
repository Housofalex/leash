"use client";
// Small reusable building blocks for the page, so the bigger components stay readable.
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { explorerTx, shortAddress } from "@/lib/leash";

// A dark box with a title.
export function Card({ title, subtitle, children, className = "" }: {
  title?: string; subtitle?: string; children: ReactNode; className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6 backdrop-blur ${className}`}>
      {title && <h2 className="text-base font-semibold text-zinc-100">{title}</h2>}
      {subtitle && <p className="mt-1 text-sm text-zinc-400">{subtitle}</p>}
      <div className={title || subtitle ? "mt-4" : ""}>{children}</div>
    </section>
  );
}

// A button. "variant" picks the color.
export function Button({ variant = "primary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger";
}) {
  const colors = {
    primary: "bg-emerald-500 text-zinc-950 hover:bg-emerald-400",
    secondary: "bg-zinc-800 text-zinc-100 hover:bg-zinc-700 border border-zinc-700",
    danger: "bg-rose-600 text-white hover:bg-rose-500",
  }[variant];
  return (
    <button
      {...props}
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition
        disabled:cursor-not-allowed disabled:opacity-50 ${colors} ${className}`}
    />
  );
}

// A text input with a label above it.
export function Field({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="block">
      <span className="text-xs font-medium uppercase tracking-wide text-zinc-400">{label}</span>
      <input
        {...props}
        className="mt-1 block h-10 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100
          placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
      />
      {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
    </label>
  );
}

// One label + value line in the status box.
export function Stat({ label, value, tone = "default" }: { label: string; value: ReactNode; tone?: "default" | "good" | "bad" }) {
  const color = tone === "good" ? "text-emerald-400" : tone === "bad" ? "text-rose-400" : "text-zinc-100";
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-1 text-lg font-semibold ${color}`}>{value}</div>
    </div>
  );
}

// "View on explorer" link for a transaction.
export function TxLink({ signature }: { signature: string }) {
  return (
    <a href={explorerTx(signature)} target="_blank" rel="noreferrer"
      className="font-mono text-xs text-emerald-400 underline decoration-emerald-400/40 hover:decoration-emerald-400">
      {shortAddress(signature)} ↗
    </a>
  );
}

// An address shown in a monospace font, with a copy button.
export function Address({ value }: { value: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-2">
      <span className="truncate font-mono text-xs text-zinc-300" title={value}>{value}</span>
      <button type="button" onClick={() => navigator.clipboard?.writeText(value)}
        className="shrink-0 rounded-md border border-zinc-700 px-2 py-0.5 text-xs text-zinc-400 hover:text-zinc-100">
        copy
      </button>
    </span>
  );
}
