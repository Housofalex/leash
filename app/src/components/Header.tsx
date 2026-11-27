"use client";
import dynamic from "next/dynamic";

// The wallet button only works in the browser, so we tell Next.js not to render it on the server.
const WalletMultiButton = dynamic(
  () => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton),
  { ssr: false },
);

export default function Header() {
  return (
    <header className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-500 text-xl text-zinc-950">⛓</div>
        <div>
          <h1 className="text-lg font-bold leading-tight">Leash</h1>
          <p className="text-xs text-zinc-400">On-chain spending rules for AI agents · devnet</p>
        </div>
      </div>
      <WalletMultiButton />
    </header>
  );
}
