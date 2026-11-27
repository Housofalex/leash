import Link from "next/link";
import Logo from "./Logo";
import { NAV, REPO_URL } from "./nav";

export default function SiteFooter() {
  return (
    <footer className="relative border-t border-line/70">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-4 max-w-sm text-sm text-muted">
            Spending rules for AI agents and trading bots, enforced on-chain. A hackathon project running on Solana devnet.
          </p>
        </div>
        <div>
          <h2 className="text-sm text-muted">Site</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {NAV.map((n) => <li key={n.href}><Link href={n.href} className="text-fg hover:text-green">{n.label}</Link></li>)}
            <li><Link href="/app" className="text-fg hover:text-green">Open app</Link></li>
          </ul>
        </div>
        <div>
          <h2 className="text-sm text-muted">Project</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li><a href={REPO_URL} target="_blank" rel="noreferrer" className="text-fg hover:text-green">Source code on GitHub ↗</a></li>
            <li className="text-muted">MIT license</li>
            <li className="text-muted">Devnet only. No real money.</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-line/70">
        <p className="mx-auto max-w-7xl px-4 py-5 text-xs text-muted sm:px-6">
          Built on Solana. Not affiliated with or endorsed by the Solana Foundation. No tracking, no cookies.
        </p>
      </div>
    </footer>
  );
}
