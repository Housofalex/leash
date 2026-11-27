import Link from "next/link";

export default function Logo({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`inline-flex items-center gap-2.5 rounded ${className}`} aria-label="Leash home">
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden="true">
        <defs>
          <linearGradient id="logo-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#9945ff" />
            <stop offset="1" stopColor="#14f195" />
          </linearGradient>
        </defs>
        <circle cx="8.5" cy="9.5" r="5" fill="none" stroke="url(#logo-grad)" strokeWidth="2.8" />
        <path d="M 13.5 10 C 18 27, 24 24, 29 13" fill="none" stroke="url(#logo-grad)" strokeWidth="2.8" strokeLinecap="round" />
      </svg>
      <span className="text-[1.35rem] font-semibold tracking-tight text-fg">Leash</span>
    </Link>
  );
}
