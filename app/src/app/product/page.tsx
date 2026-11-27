import type { Metadata } from "next";
import Link from "next/link";
import PageHero from "@/components/site/PageHero";

export const metadata: Metadata = { title: "Product" };

const AUDIENCE = [
  { title: "People using copy-trading bots", text: "Let a bot trade or pay for you without giving it the power to empty your wallet." },
  { title: "AI agent builders", text: "Give your agent a real budget for APIs, hosting or data, with limits it cannot talk its way around." },
  { title: "Teams and DAOs", text: "Hand out spending power for automation with a daily cap, a per-payment cap and an approved list of payees." },
];

const RULES = [
  { name: "Daily limit", text: "The most the agent can spend in any 24 hours. The limit rolls: there is no reset moment to exploit." },
  { name: "Limit per payment", text: "A cap on any single payment, so one mistake stays small." },
  { name: "Allowlist", text: "Up to 10 addresses the agent may pay. Everyone else is refused." },
  { name: "Pause switch", text: "One click and the agent can't pay anyone until you unpause." },
];

export default function ProductPage() {
  return (
    <main>
      <PageHero kicker="Product" title={<>Agents want your wallet. <span className="text-gradient">Give them a leash instead.</span></>}>
        Leash is a Solana program that holds an agent&apos;s money and enforces your spending rules on every payment.
      </PageHero>

      <section className="mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2">
        <div>
          <h2 className="text-3xl font-semibold tracking-tight">The problem</h2>
          <p className="mt-4 text-muted">
            Copy-trading bots and AI agents are useful because they can act without asking you each time. To do that,
            they ask for access to a wallet. A normal wallet has no limits: whoever holds the key can spend everything.
          </p>
          <p className="mt-4 text-muted">
            A bug, a prompt injection or a stolen key is enough to drain it. Limits written in the bot&apos;s own code
            don&apos;t help, because the code is exactly what can go wrong.
          </p>
        </div>
        <div>
          <h2 className="text-3xl font-semibold tracking-tight">The solution</h2>
          <p className="mt-4 text-muted">
            With Leash, the agent never holds your wallet. Your SOL sits in a vault account owned by the Leash program.
            The agent gets its own key, and that key can do exactly one thing: ask the program to make a payment.
          </p>
          <p className="mt-4 text-muted">
            The program checks every payment against your rules on-chain, before any SOL moves. If one rule fails, the
            whole transaction fails. The agent cannot change the rules, withdraw or unpause. Only you can.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight">The rules Solana enforces</h2>
        <dl className="mt-10 grid gap-px overflow-hidden rounded-3xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {RULES.map((r) => (
            <div key={r.name} className="bg-night p-6">
              <dt className="font-medium">{r.name}</dt>
              <dd className="mt-2 text-sm text-muted">{r.text}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-8 rounded-3xl border border-danger/40 bg-danger/5 p-6 sm:p-8">
          <p className="text-xl font-medium text-danger">When a rule is broken</p>
          <p className="mt-2 max-w-3xl text-muted">
            The program returns a clear reason (over the per-payment limit, over the daily limit, recipient not
            allowed, or paused), the transaction is rejected and no SOL leaves the vault. The failed attempt is
            still visible on the explorer, so you can see exactly what the agent tried.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight">Who it&apos;s for</h2>
        <ul className="mt-10 grid gap-6 md:grid-cols-3">
          {AUDIENCE.map((a) => (
            <li key={a.title} className="border-t border-line pt-6">
              <h3 className="font-medium">{a.title}</h3>
              <p className="mt-2 text-muted">{a.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mx-auto max-w-7xl px-4 pb-24 pt-8 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight">How Solana enforces it</h2>
        <ol className="mt-8 space-y-4 text-muted">
          <li><span className="text-fg">1. One account per agent.</span> A program-derived address from the owner and agent keys holds the rules and the SOL.</li>
          <li><span className="text-fg">2. Only the program can move the SOL.</span> No private key exists for the vault, so nobody can sign around the rules.</li>
          <li><span className="text-fg">3. Every payment is checked.</span> Pause, allowlist, per-payment limit and daily window are verified with checked math before lamports move.</li>
          <li><span className="text-fg">4. Every payment is logged.</span> A PaymentMade event records each successful payment for auditing.</li>
        </ol>
        <Link href="/how-to-use" className="mt-10 inline-flex h-12 items-center rounded-full bg-gradient-sol px-7 font-medium text-night">See how to use it</Link>
      </section>
    </main>
  );
}
