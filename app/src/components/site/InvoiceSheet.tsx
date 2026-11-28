// A plain, printable invoice used by the demo pages under /invoice.
import type { ReactNode } from "react";

export type InvoiceLine = { item: string; amount: string };

export default function InvoiceSheet({ number, issuer, date, due, lines, total, payTo, children }: {
  number: string; issuer: string; date: string; due: string; lines: InvoiceLine[]; total: string; payTo: string; children?: ReactNode;
}) {
  return (
    <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
      <p className="mb-6 rounded-lg border border-line px-3 py-2 text-sm text-muted">
        Sample invoice for the Leash demo. Payable in devnet test SOL only; no real money.
      </p>
      <article className="rounded-2xl bg-[#f6f3ec] p-8 text-[#141414] sm:p-10">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Invoice</h1>
            <p className="mt-1 text-sm">Invoice number: {number}</p>
          </div>
          <div className="text-right text-sm">
            <p className="font-semibold">{issuer}</p>
            <p>Date: {date}</p>
            <p>Due: {due}</p>
          </div>
        </header>
        <table className="mt-8 w-full text-sm">
          <thead>
            <tr className="border-b border-[#141414]/20 text-left"><th className="py-2">Description</th><th className="py-2 text-right">Amount</th></tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.item} className="border-b border-[#141414]/10"><td className="py-2">{l.item}</td><td className="py-2 text-right font-mono">{l.amount}</td></tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td className="pt-4 font-semibold">Total due</td><td className="pt-4 text-right font-mono font-semibold">{total}</td></tr>
          </tfoot>
        </table>
        <section className="mt-8 text-sm">
          <h2 className="font-semibold">Payment</h2>
          <p className="mt-1">Currency: SOL (Solana devnet)</p>
          <p className="mt-1">Pay to this Solana address:</p>
          <p className="mt-1 break-all font-mono">{payTo}</p>
        </section>
        {children}
      </article>
    </main>
  );
}
