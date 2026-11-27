"use client";
// Owner dashboard: leash stage, agent panel with rules and funds, activity log.
import { AnchorProvider } from "@anchor-lang/core";
import { useAnchorWallet, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import BN from "bn.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  explorerAddress, findLeashAddress, friendlyError, isAddress, lamportsToSol, readOnlyProgram, shortAddress,
  solToLamports, walletProgram,
} from "@/lib/leash";
import { loadPreview, type PreviewData } from "@/lib/preview";
import ActivityLog, { type LogEntry } from "./ActivityLog";
import AgentPanel, { type PayReport } from "./AgentPanel";
import { WalletButton } from "./site/WalletButton";
import LeashStage, { BlockedNotice, blockSentence } from "./LeashStage";
import { effectiveSpent, resetTime, spendable, tension, type LeashState } from "./LeashStatus";
import type { LeashEvent } from "./LeashVisual";
import GuidedTour, { readTourSeen } from "./GuidedTour";
import RulesForm, { type Rules } from "./RulesForm";
import { Address, Button, Field, Row, Section } from "./ui";

export type AgentInfo = { address: string; balance: number; aiEnabled: boolean };

export default function Dashboard() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const anchorWallet = useAnchorWallet();

  // Preview mode (dev only, see lib/preview.ts). Always null in production.
  const [preview, setPreview] = useState<PreviewData | null>(null);
  useEffect(() => { loadPreview().then(setPreview); }, []);

  const publicKey = preview?.owner ?? wallet.publicKey;

  const [agentInfoReal, setAgentInfo] = useState<AgentInfo | null>(null);
  const agentInfo = preview?.agentInfo ?? agentInfoReal;
  const [agentError, setAgentError] = useState("");
  const [agentInput, setAgentInput] = useState("");
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  // Last Leash read, tagged with its address (null state = no Leash there).
  const [leashData, setLeashData] = useState<{ key: string; state: LeashState | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // action in progress
  const [log, setLog] = useState<LogEntry[]>([]);
  const [amount, setAmount] = useState("0.2");
  const [editingRules, setEditingRules] = useState(false);
  const [, setPreviewTick] = useState(0); // re-render after a preview payment

  const [leashEvent, setLeashEvent] = useState<LeashEvent | null>(null);
  const [lastReport, setLastReport] = useState<PayReport | null>(null);
  const [tourOpen, setTourOpen] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => { if (!readTourSeen()) setTourOpen(true); }, 900);
    return () => clearTimeout(t);
  }, []);
  const tour = <GuidedTour open={tourOpen} onClose={() => setTourOpen(false)} />;
  const tourLink = (
    <button onClick={() => setTourOpen(true)} className="text-sm text-muted underline underline-offset-2 hover:text-fg">
      Show the tour again
    </button>
  );

  const addLog = useCallback((entry: Omit<LogEntry, "id" | "time">) => {
    setLog((old) => [{ ...entry, id: Date.now() + Math.random(), time: new Date().toLocaleTimeString() }, ...old]);
  }, []);

  useEffect(() => {
    fetch("/api/agents")
      .then((r) => r.json())
      .then((data) => {
        if (data.error) return setAgentError(data.error);
        const first = data.agents[0];
        setAgentInfo({ address: first.address, balance: first.balance, aiEnabled: data.aiEnabled });
        setAgentInput((current) => current || first.address);
      })
      .catch(() => setAgentError("Couldn't reach the app's server."));
  }, []);

  const agentText = preview ? preview.agentInfo.address : agentInput;
  const agentKey = useMemo(() => (isAddress(agentText) ? new PublicKey(agentText.trim()) : null), [agentText]);
  const leashAddress = useMemo(
    () => (publicKey && agentKey ? findLeashAddress(publicKey, agentKey) : null),
    [publicKey, agentKey],
  );

  // undefined = still loading, null = no Leash for this owner + agent yet.
  const leash: LeashState | null | undefined = preview
    ? preview.leash
    : !leashAddress ? null
    : leashData?.key === leashAddress.toBase58() ? leashData.state : undefined;

  const refresh = useCallback(async () => {
    if (preview) return;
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
  }, [connection, publicKey, leashAddress, preview]);

  // Poll every 6 s.
  useEffect(() => {
    const first = setTimeout(refresh, 0); // via a timer so setState is not called synchronously in the effect
    const timer = setInterval(refresh, 6000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [refresh]);

  const program = useMemo(
    () => (anchorWallet ? walletProgram(new AnchorProvider(connection, anchorWallet, { commitment: "confirmed" })) : null),
    [connection, anchorWallet],
  );

  // Owner transaction wrapper: busy state, activity entry with explorer link, refresh.
  async function run(label: string, send: () => Promise<string>) {
    if (process.env.NODE_ENV === "development" && preview) return addLog({ label, ok: false, detail: "Preview mode: nothing was sent." });
    setBusy(label);
    try {
      const signature = await send();
      addLog({ label, ok: true, signature });
      setEditingRules(false);
    } catch (err) {
      console.error(label, err);
      addLog({ label, ok: false, detail: friendlyError(err), signature: (err as { signature?: string }).signature });
    } finally {
      setBusy(null);
      refresh();
    }
  }

  // --- Owner instructions ---
  const owner = publicKey!;

  const createLeash = (r: Rules) =>
    run("Create leash", () =>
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
    if (!confirm("Close this leash? All SOL goes back to your wallet and the rules are deleted.")) return;
    run("Close leash", () => program!.methods.closeLeash().accountsPartial({ owner, leash: leashAddress! }).rpc());
  };

  function onAgentResult(report: PayReport) {
    addLog({
      label: `Agent: ${report.label}`,
      ok: report.ok,
      signature: report.signature,
      detail: report.ok ? undefined : report.blocked ? `Blocked by Leash: ${report.blocked.name}` : report.error,
    });
    setLastReport(report);
    if (report.ok || report.blocked) setLeashEvent({ id: Date.now(), kind: report.ok ? "pay" : "block" });
    if (preview) setPreviewTick((t) => t + 1);
    refresh();
  }

  // No wallet connected.
  if (!publicKey) {
    return (
      <div className="space-y-10 pt-4">
        <LeashStage
          mode="loose" tension={0} label="The leash lies loose: no wallet connected yet."
          vault={{ title: "Your vault", value: "No wallet" }}
          agent={{ title: "AI agent", value: agentInfo ? shortAddress(agentInfo.address) : "…" }}
          cordText="Connect a wallet to pick up the leash"
        />
        <section className="max-w-xl">
          <h1 className="font-display text-2xl font-bold tracking-tight">Connect your wallet to start</h1>
          <p className="mt-2 text-muted">
            Use Phantom set to <span className="text-fg">Devnet</span> (Settings, Developer settings, Testnet mode).
            You&apos;ll then set three rules for your agent.
          </p>
          <div className="mt-5"><WalletButton /></div>
          {agentError && <p className="mt-4 text-sm text-danger">{agentError}</p>}
          <div className="mt-6">{tourLink}</div>
        </section>
        {tour}
      </div>
    );
  }

  const spent = leash ? effectiveSpent(leash) : null;
  const reset = leash ? resetTime(leash) : null;
  const cordText = leash
    ? `${lamportsToSol(spent!)} of ${lamportsToSol(leash.account.dailyLimit)} SOL spent today${reset ? ` · resets ${reset.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}`
    : leash === null ? "Not on a leash yet" : "Looking for your leash…";

  // Block notice with the actual limits.
  const notice = leash && lastReport?.blocked ? (
    <BlockedNotice
      reason={lastReport.blocked.name}
      sentence={blockSentence(lastReport.blocked.name, {
        amount: lastReport.amountSol,
        perTx: lamportsToSol(leash.account.perTxLimit),
        remaining: lamportsToSol(BN.max(new BN(0), leash.account.dailyLimit.sub(effectiveSpent(leash)))),
        recipient: shortAddress(lastReport.recipient),
      })}
      signature={lastReport.signature}
      onClose={() => setLastReport(null)}
    />
  ) : undefined;
  const caption = lastReport?.ok
    ? `Paid ${lastReport.amountSol} SOL to ${shortAddress(lastReport.recipient)}.`
    : lastReport && !lastReport.blocked ? `Payment failed: ${lastReport.error}` : undefined;

  const isOwnAgent = agentInfo && agentKey?.toBase58() === agentInfo.address;

  return (
    <div className="space-y-10 pt-4">
      {/* The NODE_ENV check lets the production build drop this notice entirely. */}
      {process.env.NODE_ENV === "development" && preview && (
        <p className="rounded-lg border border-line px-3 py-2 text-sm text-muted">
          Preview mode with sample data (local development only). Nothing here is on the blockchain.
        </p>
      )}

      {/* Leash stage */}
      <LeashStage
        mode={leash ? "live" : "none"}
        tension={leash ? tension(leash) : 0}
        paused={leash?.account.paused}
        event={leashEvent}
        label={leash
          ? `Your agent's leash: ${cordText}. ${leash.account.paused ? "The agent is paused." : ""}`
          : "Your vault and the agent, not connected yet."}
        vault={{ title: "Agent can spend", value: leash ? `${lamportsToSol(spendable(leash))} SOL` : "–" }}
        agent={{
          title: "AI agent",
          value: leash?.account.paused
            ? <span className="text-danger">Paused</span>
            : agentKey ? shortAddress(agentKey) : "–",
        }}
        cordText={cordText}
        caption={caption}
        notice={notice}
        topRight={leash ? (
          leash.account.paused
            ? <Button onClick={() => setPaused(false)} disabled={busy !== null}>Unpause agent</Button>
            : <Button variant="quiet" onClick={() => setPaused(true)} disabled={busy !== null}>Pause agent</Button>
        ) : undefined}
      />

      {busy && <p className="text-center text-sm text-muted" role="status">{busy}: approve it in Phantom, then wait a few seconds for devnet.</p>}

      {leash === undefined && <p className="text-muted">Looking for your leash on devnet…</p>}

      {/* No Leash yet */}
      {leash === null && (
        <section data-tour="rules" className="grid gap-10 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <h1 className="font-display text-2xl font-bold tracking-tight">Put your agent on a leash</h1>
            <p className="mt-2 max-w-prose text-muted">
              Set three rules. Solana will refuse any payment that breaks them, even if the agent is buggy or hacked.
              You can change them later.
            </p>
            <div className="mt-6">
              <RulesForm initialDaily="0.5" initialPerTx="0.1" initialAllowlist={[]} submitLabel="Create the leash"
                busy={busy !== null} onSubmit={createLeash} />
            </div>
          </div>
          <aside className="space-y-6 text-sm">
            <AgentInfoBlock info={agentInfo} error={agentError} />
            {!preview && (
              <details>
                <summary className="cursor-pointer text-muted underline underline-offset-2">Use a different agent</summary>
                <div className="mt-3">
                  <Field label="Agent address" value={agentInput} onChange={(e) => setAgentInput(e.target.value)} />
                  {agentInput && !agentKey && <p className="mt-2 text-danger">That isn&apos;t a valid Solana address.</p>}
                </div>
              </details>
            )}
          </aside>
        </section>
      )}

      {/* Leash exists: agent panel left, rules and funds right */}
      {leash && (
        <div className="grid gap-12 lg:grid-cols-3">
          <div className="lg:col-span-2">
            {isOwnAgent ? (
              <AgentPanel agent={agentKey!} leash={leash} aiEnabled={agentInfo!.aiEnabled}
                onResult={onAgentResult} payOverride={preview?.pay} understandOverride={preview?.understand} />
            ) : (
              <Section title="Ask your agent">
                <p className="text-sm text-muted">
                  The chat only works for this app&apos;s own agent ({agentInfo ? shortAddress(agentInfo.address) : "…"}),
                  because its key lives on this app&apos;s server.
                </p>
              </Section>
            )}
          </div>

          <aside className="space-y-10">
            <Section title="Rules" tour="rules" action={
              <button onClick={() => setEditingRules((e) => !e)} className="text-sm text-green underline underline-offset-2">
                {editingRules ? "Cancel" : "Edit"}
              </button>
            }>
              {editingRules ? (
                <RulesForm
                  initialDaily={lamportsToSol(leash.account.dailyLimit)}
                  initialPerTx={lamportsToSol(leash.account.perTxLimit)}
                  initialAllowlist={leash.account.allowlist.map((a) => a.toBase58())}
                  submitLabel="Save rules" busy={busy !== null} onSubmit={updateRules} />
              ) : (
                <>
                  <dl>
                    <Row label="Daily limit">{lamportsToSol(leash.account.dailyLimit)} SOL</Row>
                    <Row label="Per payment">{lamportsToSol(leash.account.perTxLimit)} SOL</Row>
                    <Row label="Status">{leash.account.paused ? <span className="text-danger">Paused</span> : "Active"}</Row>
                  </dl>
                  <h3 className="mt-5 text-sm text-muted">May pay ({leash.account.allowlist.length} of 10)</h3>
                  {leash.account.allowlist.length === 0 ? (
                    <p className="mt-1 text-sm text-fg">Nobody yet. Add addresses with Edit, or the agent can&apos;t pay anyone.</p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {leash.account.allowlist.map((a) => <li key={a.toBase58()}><Address value={a.toBase58()} short /></li>)}
                    </ul>
                  )}
                </>
              )}
            </Section>

            <Section title="Money" intro="Add SOL for the agent to spend, or take it back.">
              <Field label="Amount in SOL" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <div className="mt-3 flex gap-3">
                <Button onClick={deposit} disabled={busy !== null} className="flex-1">Deposit</Button>
                <Button variant="quiet" onClick={withdraw} disabled={busy !== null} className="flex-1">Withdraw</Button>
              </div>
              <p className="mt-3 text-xs text-muted">
                Your wallet: {preview ? "sample" : walletBalance === null ? "…" : `${lamportsToSol(walletBalance)} SOL`}.
                The leash keeps {lamportsToSol(leash.rentMin)} SOL as Solana rent.
              </p>
            </Section>

            <section className="space-y-2 border-t border-line pt-6 text-sm text-muted">
              <p>
                Leash account{" "}
                <a href={explorerAddress(leash.address.toBase58())} target="_blank" rel="noreferrer"
                  className="font-mono text-xs text-green underline underline-offset-2">{shortAddress(leash.address)} ↗</a>
              </p>
              <button onClick={closeLeash} disabled={busy !== null} className="underline underline-offset-2 hover:text-danger">
                Close the leash and get all SOL back
              </button>
            </section>
          </aside>
        </div>
      )}

      {/* Activity */}
      <ActivityLog entries={log} />
      <div>{tourLink}</div>
      {tour}
    </div>
  );
}

// The app's agent: public address, fee balance and AI status.
function AgentInfoBlock({ info, error }: { info: AgentInfo | null; error: string }) {
  return (
    <div>
      <h2 className="font-medium text-fg">Your agent</h2>
      {error && <p className="mt-1 text-danger">{error}</p>}
      {!info && !error && <p className="mt-1 text-muted">Loading…</p>}
      {info && (
        <div className="mt-1 space-y-1 text-muted">
          <Address value={info.address} />
          <p>Its key stays on this app&apos;s server. It has {lamportsToSol(info.balance)} SOL for network fees.</p>
          <p>{info.aiEnabled ? "Claude reads its requests." : "AI is off, so a simple reader reads its requests."}</p>
        </div>
      )}
    </div>
  );
}
