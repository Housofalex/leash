"use client";
// The owner's dashboard: find/create the Leash, see its live status, and control it.
import { AnchorProvider } from "@anchor-lang/core";
import { useAnchorWallet, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  findLeashAddress, friendlyError, isAddress, lamportsToSol, readOnlyProgram, solToLamports, walletProgram,
} from "@/lib/leash";
import ActivityLog, { type LogEntry } from "./ActivityLog";
import AgentPanel from "./AgentPanel";
import LeashStatus, { type LeashState } from "./LeashStatus";
import RulesForm, { type Rules } from "./RulesForm";
import { Address, Button, Card, Field } from "./ui";

// What /api/agent tells us about the agent (public info only).
export type AgentInfo = { address: string; balance: number; aiEnabled: boolean };

export default function Dashboard() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const anchorWallet = useAnchorWallet(); // the connected wallet, in the shape Anchor needs

  const [agentInfo, setAgentInfo] = useState<AgentInfo | null>(null);
  const [agentError, setAgentError] = useState("");
  const [agentInput, setAgentInput] = useState(""); // which agent this Leash is for
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  // The last Leash we read, tagged with its address (null state = no Leash there yet).
  const [leashData, setLeashData] = useState<{ key: string; state: LeashState | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // name of the action in progress
  const [log, setLog] = useState<LogEntry[]>([]);
  const [amount, setAmount] = useState("0.2");

  // Add a line to the activity list (newest on top).
  const addLog = useCallback((entry: Omit<LogEntry, "id" | "time">) => {
    setLog((old) => [{ ...entry, id: Date.now() + Math.random(), time: new Date().toLocaleTimeString() }, ...old]);
  }, []);

  // 1. Ask our server for the agent's public address (once, when the page opens).
  useEffect(() => {
    fetch("/api/agent")
      .then((r) => r.json())
      .then((data) => {
        if (data.error) return setAgentError(data.error);
        setAgentInfo(data);
        setAgentInput((current) => current || data.address);
      })
      .catch(() => setAgentError("Could not reach /api/agent"));
  }, []);

  const agentKey = useMemo(() => (isAddress(agentInput) ? new PublicKey(agentInput.trim()) : null), [agentInput]);
  const leashAddress = useMemo(
    () => (publicKey && agentKey ? findLeashAddress(publicKey, agentKey) : null),
    [publicKey, agentKey],
  );

  // undefined = still loading, null = no Leash for this owner + agent yet.
  const leash: LeashState | null | undefined = !leashAddress
    ? null
    : leashData?.key === leashAddress.toBase58() ? leashData.state : undefined;

  // 2. Read the Leash account + balances from devnet.
  const refresh = useCallback(async () => {
    if (publicKey) connection.getBalance(publicKey).then(setWalletBalance).catch(() => {});
    if (!leashAddress) return;
    const key = leashAddress.toBase58();
    try {
      const program = readOnlyProgram(connection);
      const info = await connection.getAccountInfo(leashAddress);
      if (!info) return setLeashData({ key, state: null });
      const account = program.coder.accounts.decode("leash", info.data);
      const rentMin = await connection.getMinimumBalanceForRentExemption(info.data.length);
      setLeashData({ key, state: { address: leashAddress, account, balance: info.lamports, rentMin, now: Math.floor(Date.now() / 1000) } });
    } catch (err) {
      console.error("refresh failed", err);
    }
  }, [connection, publicKey, leashAddress]);

  // Refresh now, and then every 6 seconds ("live" status).
  useEffect(() => {
    const first = setTimeout(refresh, 0); // read right away (from a timer, as React prefers)
    const timer = setInterval(refresh, 6000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [refresh]);

  // A Program object that sends transactions signed by Phantom.
  const program = useMemo(
    () => (anchorWallet ? walletProgram(new AnchorProvider(connection, anchorWallet, { commitment: "confirmed" })) : null),
    [connection, anchorWallet],
  );

  // Run one owner transaction: show "busy", log the result with its explorer link, refresh.
  async function run(label: string, send: () => Promise<string>) {
    setBusy(label);
    try {
      const signature = await send();
      addLog({ label, ok: true, signature });
    } catch (err) {
      console.error(label, err);
      addLog({ label, ok: false, detail: friendlyError(err), signature: (err as { signature?: string }).signature });
    } finally {
      setBusy(null);
      refresh();
    }
  }

  // --- The owner actions. Each one calls one instruction of the program. ---
  const owner = publicKey!;

  const createLeash = (r: Rules) =>
    run("Create Leash", () =>
      program!.methods.createLeash(agentKey!, r.dailyLimit, r.perTxLimit, r.allowlist)
        .accountsPartial({ owner, leash: leashAddress!, systemProgram: SystemProgram.programId }).rpc());

  const updateRules = (r: Rules) =>
    run("Update rules", () =>
      program!.methods.updateRules(r.dailyLimit, r.perTxLimit, r.allowlist)
        .accountsPartial({ owner, leash: leashAddress! }).rpc());

  const setPaused = (paused: boolean) =>
    run(paused ? "Pause agent" : "Unpause agent", () =>
      program!.methods.setPaused(paused).accountsPartial({ owner, leash: leashAddress! }).rpc());

  const deposit = () =>
    run(`Deposit ${amount} SOL`, () =>
      program!.methods.deposit(solToLamports(amount))
        .accountsPartial({ owner, leash: leashAddress!, systemProgram: SystemProgram.programId }).rpc());

  const withdraw = () =>
    run(`Withdraw ${amount} SOL`, () =>
      program!.methods.withdraw(solToLamports(amount)).accountsPartial({ owner, leash: leashAddress! }).rpc());

  const closeLeash = () => {
    if (!confirm("Close this Leash? All SOL goes back to your wallet and the rules are deleted.")) return;
    run("Close Leash", () => program!.methods.closeLeash().accountsPartial({ owner, leash: leashAddress! }).rpc());
  };

  // --- Screen ---
  if (!publicKey) {
    return (
      <div className="space-y-6">
        <Card title="An AI agent wallet with rules it cannot break"
          subtitle="You (the owner) set a daily limit, a per-payment limit and an allowlist. A Solana program enforces them, so even a buggy or hacked agent cannot overspend.">
          <p className="text-sm text-zinc-400">Connect Phantom (set to <b>Devnet</b>) with the green button to start.</p>
        </Card>
        <AgentCard info={agentInfo} error={agentError} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Your wallet (owner)">
          <Address value={publicKey.toBase58()} />
          <p className="mt-2 text-sm text-zinc-400">Balance: {walletBalance === null ? "…" : `${lamportsToSol(walletBalance)} SOL`}</p>
        </Card>
        <AgentCard info={agentInfo} error={agentError} />
      </div>

      <Card title="Which agent?" subtitle="A Leash belongs to one owner + one agent. By default this is the app's own agent.">
        <Field label="Agent address" value={agentInput} onChange={(e) => setAgentInput(e.target.value)} placeholder="Agent public key" />
        {agentInput && !agentKey && <p className="mt-2 text-sm text-rose-300">This is not a valid Solana address.</p>}
      </Card>

      {agentKey && leash === undefined && <Card><p className="text-sm text-zinc-400">Loading Leash…</p></Card>}

      {agentKey && leash === null && (
        <Card title="Create a Leash" subtitle="Set the rules. You can change them later.">
          <RulesForm initialDaily="0.5" initialPerTx="0.1" initialAllowlist={[]} submitLabel="Create Leash"
            busy={busy !== null} onSubmit={createLeash} />
        </Card>
      )}

      {leash && (
        <>
          <Card title="Live status">
            <LeashStatus state={leash} />
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Money" subtitle="Deposit SOL for the agent to spend, or take it back.">
              <Field label="Amount (SOL)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Button onClick={deposit} disabled={busy !== null}>Deposit</Button>
                <Button variant="secondary" onClick={withdraw} disabled={busy !== null}>Withdraw</Button>
              </div>
            </Card>

            <Card title="Emergency stop" subtitle="Paused = the agent cannot pay anyone until you unpause.">
              {leash.account.paused ? (
                <Button className="w-full" onClick={() => setPaused(false)} disabled={busy !== null}>▶ Unpause agent</Button>
              ) : (
                <Button variant="danger" className="w-full" onClick={() => setPaused(true)} disabled={busy !== null}>⏸ Pause agent</Button>
              )}
              <button onClick={closeLeash} disabled={busy !== null}
                className="mt-4 text-xs text-zinc-500 underline hover:text-rose-400">Close Leash and get all SOL back</button>
            </Card>
          </div>

          {/* The agent side: only for the app's own agent (its key is on our server). */}
          {agentInfo && agentKey?.toBase58() === agentInfo.address ? (
            <AgentPanel owner={publicKey} leash={leash} aiEnabled={agentInfo.aiEnabled}
              onPaid={(entry) => { addLog(entry); refresh(); }} />
          ) : (
            <Card title="Agent panel"><p className="text-sm text-zinc-400">The agent panel only works for the app&apos;s own agent ({agentInfo ? agentInfo.address : "…"}).</p></Card>
          )}

          <Card title="Update rules">
            {/* key=...: rebuild the form with fresh values when the rules change on-chain */}
            <RulesForm
              key={`${leash.account.dailyLimit}-${leash.account.perTxLimit}-${leash.account.allowlist.join()}`}
              initialDaily={lamportsToSol(leash.account.dailyLimit)}
              initialPerTx={lamportsToSol(leash.account.perTxLimit)}
              initialAllowlist={leash.account.allowlist.map((a) => a.toBase58())}
              submitLabel="Save rules" busy={busy !== null} onSubmit={updateRules} />
          </Card>
        </>
      )}

      {busy && <p className="text-center text-sm text-zinc-400">⏳ {busy}: approve in Phantom, then wait for devnet…</p>}
      <ActivityLog entries={log} />
    </div>
  );
}

// Shows the agent's address (from our server) so you can use it in a Leash.
function AgentCard({ info, error }: { info: AgentInfo | null; error: string }) {
  return (
    <Card title="Agent wallet" subtitle="The AI agent's own key. It lives on the server and only signs agent payments.">
      {error && <p className="text-sm text-rose-300">{error}</p>}
      {!info && !error && <p className="text-sm text-zinc-500">Loading…</p>}
      {info && (
        <>
          <Address value={info.address} />
          <p className="mt-2 text-sm text-zinc-400">
            Fee balance: {lamportsToSol(info.balance)} SOL ·{" "}
            {info.aiEnabled ? <span className="text-emerald-400">AI on (Claude)</span> : <span className="text-amber-400">AI off (simple fallback)</span>}
          </p>
        </>
      )}
    </Card>
  );
}
