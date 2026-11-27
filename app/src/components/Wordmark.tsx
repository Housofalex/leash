import Link from "next/link";

// The logo: a small ring with a cord hanging from it, and the word "Leash".
export default function Wordmark({ sub }: { sub?: string }) {
  return (
    <Link href="/" className="inline-flex items-center gap-2.5 rounded" aria-label="Leash home">
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden="true">
        <circle cx="9" cy="10" r="5" fill="none" stroke="var(--color-brass)" strokeWidth="2.5" />
        <path d="M 14 10 Q 21 26 29 14" fill="none" stroke="var(--color-brass)" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <span className="font-display text-xl font-extrabold tracking-tight text-bone">Leash</span>
      {sub && <span className="ml-1 rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-stone">{sub}</span>}
    </Link>
  );
}
