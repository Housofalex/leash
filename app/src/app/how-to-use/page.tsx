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
    </main>
  );
}
