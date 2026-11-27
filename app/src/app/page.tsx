import Link from "next/link";
import LandingDemo from "@/components/LandingDemo";
import Wordmark from "@/components/Wordmark";

// The first screen: one sentence of story, the leash demo, one button into the app.
export default function Home() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
      <header className="flex h-16 items-center justify-between">
        <Wordmark />
        <Link href="/app" className="text-sm text-stone underline underline-offset-4 hover:text-bone">Open the app</Link>
      </header>

      <section className="pt-8 sm:pt-14">
        <h1 className="max-w-3xl font-display text-[2rem] font-extrabold leading-[1.08] tracking-tight text-bone sm:text-5xl">
          Copy-trading bots and AI agents want access to your wallet.{" "}
          <span className="text-brass">Leash lets them spend only within rules that Solana itself enforces.</span>
        </h1>

        <div className="mt-8 sm:mt-12">
          <LandingDemo />
        </div>

        <div className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
          <Link href="/app"
            className="inline-flex h-12 items-center rounded-lg bg-brass px-6 text-base font-medium text-ink hover:bg-[#e6b65b]">
            Open the app
          </Link>
          <span className="text-sm text-stone">Runs on Solana devnet with test SOL. Connect Phantom to try it.</span>
        </div>
      </section>

      <section className="mt-16 border-t border-line pt-8">
        <h2 className="font-display text-xl font-bold tracking-tight">How the leash works</h2>
        <dl className="mt-4 grid gap-6 sm:grid-cols-3">
          <div>
            <dt className="font-medium text-bone">You set the rules</dt>
            <dd className="mt-1 text-sm text-stone">A daily limit, a limit per payment, and up to 10 addresses the agent may pay.</dd>
          </div>
          <div>
            <dt className="font-medium text-bone">Solana enforces them</dt>
            <dd className="mt-1 text-sm text-stone">The money sits in a program account. Every payment is checked on-chain, so a buggy or hacked agent can&apos;t go around the rules.</dd>
          </div>
          <div>
            <dt className="font-medium text-bone">You keep the off switch</dt>
            <dd className="mt-1 text-sm text-stone">Pause the agent, change the rules, or take your SOL back at any time. Only you can.</dd>
          </div>
        </dl>
      </section>
    </main>
  );
}
