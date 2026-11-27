"use client";
// Wraps the whole app so every component can use the wallet and the devnet connection.
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { useMemo, type ReactNode } from "react";
import { RPC_URL } from "@/lib/leash";

// The wallet adapter styles for the "Select wallet" popup (local copy, no Google fonts).
import "@/styles/wallet-adapter.css";

export default function Providers({ children }: { children: ReactNode }) {
  // Only Phantom is offered. (useMemo = create it once, not on every render.)
  const wallets = useMemo(() => [new PhantomWalletAdapter()], []);

  return (
    // ConnectionProvider: every request goes to devnet (RPC_URL).
    <ConnectionProvider endpoint={RPC_URL} config={{ commitment: "confirmed" }}>
      {/* autoConnect: reconnect Phantom automatically after a page reload */}
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
