import type { Metadata } from "next";
import PageHero from "@/components/site/PageHero";

export const metadata: Metadata = { title: "Roadmap" };

const ITEMS: { title: string; text: string; status: "done" | "next" | "later" }[] = [
  { status: "done", title: "On-chain rules on devnet", text: "Daily limit, per-payment limit, allowlist and pause, enforced by the Leash program." },
  { status: "done", title: "Owner dashboard", text: "Create a leash, deposit, withdraw, pause, change rules, with explorer links for every transaction." },
  { status: "done", title: "Agent with AI request reading", text: "Plain-language payment requests, explained before you confirm. The agent key stays on the server." },
  { status: "done", title: "Blocked by Leash demo", text: "Rule breaks are rejected on-chain and shown with the exact reason." },
  { status: "done", title: "Multiple agents per owner", text: "One vault, one rope per agent: each agent has its own name, color, rules, budget and pause, plus a pause-all switch." },
  { status: "done", title: "Wallet sign-in for the agent API", text: "Only the leash owner can trigger their agents; rate limits and a daily AI budget protect the server." },
  { status: "done", title: "Activity log across devices", text: "Every payment, block, deposit, withdrawal, pause and rule change is saved per agent with explorer links; agent names follow you to any device." },
  { status: "done", title: "Voice requests and answers", text: "Speak a payment request and hear the agent answer, including why Leash blocked a payment. Powered by ElevenLabs." },
  { status: "done", title: "Pay an invoice from a link", text: "Firecrawl reads the invoice; Leash checks every field against the page, ignores instructions hidden in it, and you confirm." },
  { status: "done", title: "Ready for serverless hosting", text: "Rate limits, AI budget and sessions are shared through the database, and agent keys are stored encrypted, so it runs on Vercel." },
  { status: "done", title: "Rolling 24-hour limit", text: "The daily limit holds for any 24 hours, with no reset moment an agent could exploit." },
  { status: "next", title: "Multisig upgrade authority", text: "Program upgrades need several signatures instead of a single key." },
  { status: "next", title: "Security audit and mainnet", text: "An external review of the program before it handles real money." },
  { status: "next", title: "SPL tokens like USDC", text: "Limits and payments in stablecoins, not only SOL." },

  { status: "later", title: "Voice commands for the owner", text: "Pause an agent or check spending by voice, with the same wallet confirmation." },
  { status: "later", title: "Mobile app", text: "Approve, pause and watch your agents from your phone." },
];

const LABEL = { done: "Done", next: "Next", later: "Planned" };

export default function RoadmapPage() {
  return (
    <main>
      <PageHero kicker="Roadmap" title={<>Built for the hackathon. <span className="text-gradient">Designed to go further.</span></>}>
        What works today on Solana devnet, and what is planned next.
      </PageHero>
      <section className="mx-auto max-w-4xl px-4 pb-24 sm:px-6">
        <ol className="relative border-l border-line">
          {ITEMS.map((it) => (
            <li key={it.title} className="relative pb-10 pl-8 last:pb-0">
              <span aria-hidden="true" className={`absolute -left-[7px] top-1.5 h-3.5 w-3.5 rounded-full border-2 border-night ${
                it.status === "done" ? "bg-green" : it.status === "next" ? "bg-purple" : "bg-line"}`} />
              <span className={`inline-block rounded-full px-2.5 py-0.5 font-mono text-xs ${
                it.status === "done" ? "bg-green/10 text-green" : it.status === "next" ? "bg-purple/15 text-[#c4a1ff]" : "bg-line text-muted"}`}>
                {LABEL[it.status]}
              </span>
              <h2 className="mt-2 text-xl font-medium">{it.title}</h2>
              <p className="mt-1 text-muted">{it.text}</p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
