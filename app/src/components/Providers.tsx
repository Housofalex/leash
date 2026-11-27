"use client";
// App-wide wallet and devnet connection providers.
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { useMemo, type ReactNode } from "react";
import { RPC_URL } from "@/lib/leash";

// Local copy of the wallet adapter styles (no Google Fonts request).
import "@/styles/wallet-adapter.css";

export default function Providers({ children }: { children: ReactNode }) {
  // Phantom only.
  const wallets = useMemo(() => [new PhantomWalletAdapter()], []);

  return (
    <ConnectionProvider endpoint={RPC_URL} config={{ commitment: "confirmed" }}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
