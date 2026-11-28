import type { Metadata } from "next";
import Link from "next/link";
import LeashTeardown from "@/components/LeashTeardown";
import PageHero from "@/components/site/PageHero";

export const metadata: Metadata = { title: "How to use" };

const STEPS = [
  { title: "Connect Phantom on devnet", text: "In Phantom: Settings, Developer settings, Testnet mode, Solana Devnet. Get free test SOL from a devnet faucet." },
  { title: "Put your agent on a leash", text: "Open the app. The agent's address is filled in. Set a daily limit, a limit per payment and who it may pay, then create the leash." },
  { title: "Fill the vault", text: "Deposit some test SOL. The agent can only spend what is in the vault, and the vault always keeps its small rent reserve." },
  { title: "Let the agent pay", text: "Type a request like \"pay 0.01 SOL to <address> for hosting\". The agent explains it, you confirm, Solana checks it." },
  { title: "Try to break the rules", text: "Press Try to overspend. Solana rejects the payment and the leash snaps tight. Pause, withdraw or change rules at any time." },
];

const MULTI = [
  { title: "Add an agent", text: "Press Add agent and give it a name. Choose a new app-managed agent (this app creates and keeps its key) or paste the address of an agent that runs elsewhere." },
  { title: "Give it a leash", text: "Select the agent, set its own daily limit, per-payment limit and allowlist, and deposit SOL for it. App-managed agents also need a little SOL for network fees." },
  { title: "Check who is who", text: "The color and name are on everything: its rope, its label in 3D, the tabs, its rules, its money and its activity. Rename an agent any time." },
  { title: "Talk to your agent", text: "Click Speak, say a request like \"pay 0.01 SOL to the shop for hosting\" and click Stop. The agent answers out loud; mute it any time. The microphone only runs while you record." },
  { title: "Pay an invoice", text: "Paste a link to an invoice page under Pay an invoice. The agent reads the amount, address and purpose, warns you about anything odd, and you confirm. Rules still apply: an address that is not on the allowlist is blocked." },
  { title: "Stop everyone at once", text: "Pause all agents stops every active agent with one wallet approval. Resume all agents starts them again, also with one approval." },
];

export default function HowToUsePage() {
  return (
    <main>
      <PageHero kicker="How to use" title={<>Four pieces, <span className="text-gradient">one rope.</span></>}>
        Spin the leash, take it apart and see what each piece does. Then set one up in five steps.
      </PageHero>
      <section className="mx-auto max-w-7xl px-4 sm:px-6">
        <LeashTeardown />
      </section>
      <section className="mx-auto max-w-7xl px-4 py-24 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Set it up in five steps</h2>
        <ol className="mt-10 grid gap-px overflow-hidden rounded-3xl border border-line bg-line md:grid-cols-5">
          {STEPS.map((s, i) => (
            <li key={s.title} className="bg-night p-6">
              <span className="text-gradient font-mono text-sm">{String(i + 1).padStart(2, "0")}</span>
              <h3 className="mt-3 font-medium">{s.title}</h3>
              <p className="mt-2 text-sm text-muted">{s.text}</p>
            </li>
          ))}
        </ol>
        <Link href="/app" className="mt-10 inline-flex h-12 items-center rounded-full bg-gradient-sol px-7 font-medium text-night">Open the app</Link>
      </section>
      <section className="mx-auto max-w-7xl px-4 pb-24 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Several agents, voice and invoices</h2>
        <p className="mt-3 max-w-2xl text-muted">
          Each agent gets its own leash: its own rules, its own SOL and its own pause switch. In the app they all hang
          from your vault on separate ropes, each in its own color. Talk to them or hand them an invoice; you still
          confirm every payment.
        </p>
        <ol className="mt-10 grid gap-px overflow-hidden rounded-3xl border border-line bg-line md:grid-cols-3">
          {MULTI.map((s, i) => (
            <li key={s.title} className="bg-night p-6">
              <span className="text-gradient font-mono text-sm">{String(i + 1).padStart(2, "0")}</span>
              <h3 className="mt-3 font-medium">{s.title}</h3>
              <p className="mt-2 text-sm text-muted">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
