import type { Metadata } from "next";
import PageHero from "@/components/site/PageHero";
import { REPO_URL } from "@/components/site/nav";

export const metadata: Metadata = { title: "Legal" };

const NOTES = [
  { title: "Hackathon project", text: "Leash was built for a Solana hackathon. It is a prototype, not a finished financial product." },
  { title: "Open source", text: "The code is published under the MIT license. Copyright (c) 2026 Slix." },
  { title: "Devnet only", text: "Everything runs on Solana devnet with test SOL. No real money is used, and nothing here is financial advice." },
  { title: "No tracking", text: "No analytics, no cookies, no third-party scripts. Fonts and assets are served from this site." },
  { title: "Browser storage", text: "Your browser keeps whether you have seen the tour, your agent names and a one-hour sign-in session. Nothing else." },
  { title: "Saved activity", text: "When enabled, the server saves your agents' names and an activity log (wallet and agent addresses, amounts, results, transaction signatures) in a database in Zurich, readable only after you sign in with your wallet. No IP addresses, no names or emails." },
];

export default function LegalPage() {
  return (
    <main>
      <PageHero kicker="Legal" title={<>Impressum <span className="text-gradient">coming soon.</span></>}>
        The full legal notice will be published here.
      </PageHero>
      <section className="mx-auto max-w-4xl px-4 pb-24 sm:px-6">
        <dl className="grid gap-px overflow-hidden rounded-3xl border border-line bg-line sm:grid-cols-2">
          {NOTES.map((n) => (
            <div key={n.title} className="bg-night p-6">
              <dt className="font-medium">{n.title}</dt>
              <dd className="mt-2 text-sm text-muted">{n.text}</dd>
            </div>
          ))}
          <div className="bg-night p-6">
            <dt className="font-medium">Contact</dt>
            <dd className="mt-2 text-sm text-muted">
              Please use the{" "}
              <a href={REPO_URL} target="_blank" rel="noreferrer" className="text-green underline underline-offset-2">GitHub repository</a>{" "}
              (issues) for questions and reports.
            </dd>
          </div>
        </dl>
      </section>
    </main>
  );
}
