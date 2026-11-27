"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { WalletButton } from "./WalletButton";
import Logo from "./Logo";
import { NAV } from "./nav";


export default function SiteNav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const inApp = path.startsWith("/app");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [open]);

  return (
    <header className={`fixed inset-x-0 top-0 z-40 transition-colors duration-300 ${
      scrolled || open ? "border-b border-line/70 bg-night/75 backdrop-blur-xl" : "border-b border-transparent"}`}>
      <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6" aria-label="Main">
        <Logo />
        <ul className="hidden items-center gap-1 md:flex">
          {NAV.map((n) => (
            <li key={n.href}>
              <Link href={n.href} aria-current={path === n.href ? "page" : undefined}
                className={`rounded-full px-3.5 py-2 text-sm transition-colors ${path === n.href ? "text-fg" : "text-muted hover:text-fg"}`}>
                {n.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          {inApp ? <span data-tour="wallet"><WalletButton /></span> : (
            <Link href="/app" className="hidden h-10 items-center rounded-full bg-gradient-sol px-5 text-sm font-medium text-night transition-transform hover:scale-[1.03] sm:inline-flex">
              Open app
            </Link>
          )}
          <button className="grid h-10 w-10 place-items-center rounded-full border border-line md:hidden"
            aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}>
            <span className="relative block h-3 w-4">
              <span className={`absolute left-0 top-0 h-0.5 w-4 bg-fg transition-transform ${open ? "translate-y-[5px] rotate-45" : ""}`} />
              <span className={`absolute bottom-0 left-0 h-0.5 w-4 bg-fg transition-transform ${open ? "-translate-y-[5px] -rotate-45" : ""}`} />
            </span>
          </button>
        </div>
      </nav>
      {open && (
        <div id="mobile-menu" className="h-[calc(100svh-4rem)] overflow-y-auto px-6 pb-10 pt-6 md:hidden">
          <ul className="space-y-1">
            {NAV.map((n, i) => (
              <li key={n.href} className="rise-in" style={{ animationDelay: `${i * 50}ms` }}>
                <Link href={n.href} onClick={() => setOpen(false)} className="block py-3 text-3xl font-medium tracking-tight text-fg">
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
          {!inApp && (
            <Link href="/app" onClick={() => setOpen(false)}
              className="mt-8 inline-flex h-12 items-center rounded-full bg-gradient-sol px-6 font-medium text-night">
              Open app
            </Link>
          )}
        </div>
      )}
    </header>
  );
}
