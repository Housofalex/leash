import Link from "next/link";
import IntroExperience from "@/components/intro/IntroExperience";

const NEXT_STEPS = [
  { href: "/product", title: "Product", text: "The problem with handing bots your keys, and how on-chain rules fix it." },
  { href: "/how-to-use", title: "How to use", text: "Take the leash apart in 3D, then set one up in five steps." },
  { href: "/roadmap", title: "Roadmap", text: "What works today on devnet, and what comes next." },
];

export default function Home() {
  return (
    <main>
      <IntroExperience />
      <section className="relative mx-auto max-w-7xl px-4 py-24 sm:px-6 sm:py-32">
        <p className="font-mono text-xs text-muted">After the intro</p>
        <h2 className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">
          Let agents work for you. <span className="text-gradient">Keep the keys to the limits.</span>
        </h2>
        <ul className="mt-12 grid gap-px overflow-hidden rounded-3xl border border-line bg-line md:grid-cols-3">
          {NEXT_STEPS.map((s) => (
            <li key={s.href} className="bg-night">
              <Link href={s.href} className="group flex h-full flex-col justify-between gap-10 p-7 transition-colors hover:bg-panel">
                <div>
                  <h3 className="text-xl font-medium">{s.title}</h3>
                  <p className="mt-2 text-muted">{s.text}</p>
                </div>
                <span className="text-sm text-green transition-transform group-hover:translate-x-1">Read more →</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
