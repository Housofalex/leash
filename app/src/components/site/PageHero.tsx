import type { ReactNode } from "react";

export default function PageHero({ kicker, title, children }: { kicker: string; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="relative overflow-hidden pb-14 pt-32 sm:pb-20 sm:pt-40">
      <div className="aurora grid-texture pointer-events-none absolute inset-0" />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6">
        <p className="rise-in font-mono text-xs text-green">{kicker}</p>
        <h1 className="rise-in mt-4 max-w-4xl text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl" style={{ animationDelay: "80ms" }}>
          {title}
        </h1>
        {children && <div className="rise-in mt-6 max-w-2xl text-lg text-muted" style={{ animationDelay: "200ms" }}>{children}</div>}
      </div>
    </header>
  );
}
