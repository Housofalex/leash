"use client";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useState } from "react";
import { lamportsToSol } from "@/lib/leash";
import { Address, Card } from "./ui";

export default function Dashboard() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [balance, setBalance] = useState<number | null>(null);

  // When the wallet connects, read its SOL balance from devnet.
  useEffect(() => {
    if (!publicKey) return;
    connection.getBalance(publicKey).then(setBalance).catch(() => setBalance(null));
  }, [connection, publicKey]);

  if (!publicKey) {
    return (
      <Card title="Connect your wallet" subtitle="Connect Phantom (set to Devnet) to manage your agent's Leash." >
        <p className="text-sm text-zinc-400">Use the green button at the top right.</p>
      </Card>
    );
  }

  return (
    <Card title="Your wallet (owner)">
      <Address value={publicKey.toBase58()} />
      <p className="mt-2 text-sm text-zinc-400">
        Balance: {balance === null ? "…" : `${lamportsToSol(balance)} SOL`}
      </p>
    </Card>
  );
}
