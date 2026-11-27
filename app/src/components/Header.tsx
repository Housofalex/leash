"use client";
import dynamic from "next/dynamic";
import Wordmark from "./Wordmark";

// The wallet button only works in the browser, so we tell Next.js not to render it on the server.
const WalletMultiButton = dynamic(
  () => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton),
  { ssr: false },
);

// Top bar of the app: logo + "devnet" tag on the left, wallet button on the right.
export default function Header() {
  return (
    <header className="flex h-16 items-center justify-between gap-3">
      <Wordmark sub="devnet" />
      <WalletMultiButton />
    </header>
  );
}
