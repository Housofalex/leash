"use client";
import dynamic from "next/dynamic";
import Wordmark from "./Wordmark";

// The wallet button only works in the browser, so we tell Next.js not to render it on the server.
// We pass our own button texts (sentence case) instead of the library's defaults.
const LABELS = {
  "change-wallet": "Change wallet",
  connecting: "Connecting…",
  "copy-address": "Copy address",
  copied: "Copied",
  disconnect: "Disconnect",
  "has-wallet": "Connect",
  "no-wallet": "Connect wallet",
} as const;
const BaseButton = dynamic(
  () => import("@solana/wallet-adapter-react-ui").then((m) => m.BaseWalletMultiButton),
  { ssr: false },
);
export function WalletButton() {
  return <BaseButton labels={LABELS} />;
}

// Top bar of the app: logo + "devnet" tag on the left, wallet button on the right.
export default function Header() {
  return (
    <header className="flex h-16 items-center justify-between gap-3">
      <Wordmark sub="devnet" />
      <WalletButton />
    </header>
  );
}
