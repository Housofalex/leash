"use client";
// Owner dashboard for several agents: one vault with a rope per agent, an agent switcher,
// and a detail panel (rules, money, pause, chat, activity) for the selected agent.
import { AnchorProvider } from "@anchor-lang/core";
import { useAnchorWallet, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fromSaved, mergeActivity, type LogEntry, type SavedActivity } from "@/lib/activity";
import { addEntry, cleanName, loadRegistry, saveRegistry, type AgentEntry, type AgentKind } from "@/lib/agentRegistry";
import {
  decodeLeash, findLeashAddress, friendlyError, lamportsToSol, PROGRAM_ID, readOnlyProgram, solToLamports, walletProgram,
} from "@/lib/leash";
import { loadPreview, type PreviewData } from "@/lib/preview";
import ActivityLog from "./ActivityLog";
import AddAgentDialog, { type NewAgent } from "./AddAgentDialog";
import AgentDetail, { type AgentView } from "./AgentDetail";
import type { PayReport } from "./AgentPanel";
import AgentsStage from "./AgentsStage";
import GuidedTour, { readTourSeen } from "./GuidedTour";
import LeashStage from "./LeashStage";
import { spentLast24h, tension, type LeashState } from "./LeashStatus";
import type { LeashEvent } from "./LeashVisual";
import type { Rules } from "./RulesForm";
import { WalletButton } from "./site/WalletButton";
import { Button } from "./ui";
import { SESSION_EVENT, useOwnerSession } from "./useOwnerSession";

type ServerAgent = { address: string; balance: number; kind: "default" | "managed" };
const FEE_TOP_UP = "0.05";

export default function Dashboard() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const anchorWallet = useAnchorWallet();
  const { authFetch, hasSession, signIn } = useOwnerSession();

  // Preview mode (dev only, see lib/preview.ts). Always null in production.
  const [preview, setPreview] = useState<PreviewData | null>(null);
  useEffect(() => { loadPreview().then(setPreview); }, []);
  const publicKey = preview?.owner ?? wallet.publicKey;
  const ownerKey = publicKey?.toBase58() ?? "";

  const [serverAgents, setServerAgents] = useState<ServerAgent[]>([]);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [invoiceEnabled, setInvoiceEnabled] = useState(false);
  const [serverError, setServerError] = useState("");
  const [registry, setRegistry] = useState<AgentEntry[]>([]);
  const [leashes, setLeashes] = useState<LeashState[] | null>(null);
  const [fees, setFees] = useState<Record<string, number>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [events, setEvents] = useState<Record<string, LeashEvent>>({});
  const [reports, setReports] = useState<Record<string, PayReport | null>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [, setPreviewTick] = useState(0);
  // Supabase-backed storage (activity history, names across devices); off until configured.
  const [storage, setStorage] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [saved, setSaved] = useState<LogEntry[]>([]);
  const [registryOwner, setRegistryOwner] = useState<string | null>(null);
  const [namesLoadedFor, setNamesLoadedFor] = useState<string | null>(null);
  const syncedNames = useRef<Map<string, string>>(new Map());
  const syncReady = storage && signedIn && !preview;

  useEffect(() => {
    const t = setTimeout(() => { if (!readTourSeen()) setTourOpen(true); }, 900);
    return () => clearTimeout(t);
  }, []);

  // Names and colors for this wallet.
  useEffect(() => {
    if (!ownerKey) return;
    const t = setTimeout(() => {
      setRegistry(preview ? preview.registry : loadRegistry(ownerKey));
      setRegistryOwner(ownerKey);
    }, 0);
    return () => clearTimeout(t);
  }, [ownerKey, preview]);

  useEffect(() => {
    const t = setTimeout(() => setSaved([]), 0);
    return () => clearTimeout(t);
  }, [ownerKey]);

  useEffect(() => {
    const check = () => setSignedIn(hasSession());
    const t = setTimeout(check, 0);
    window.addEventListener(SESSION_EVENT, check);
    return () => { clearTimeout(t); window.removeEventListener(SESSION_EVENT, check); };
  }, [hasSession, ownerKey]);

  const updateRegistry = useCallback((fn: (r: AgentEntry[]) => AgentEntry[]) => {
    setRegistry((old) => {
      const next = fn(old);
      if (ownerKey && !preview && next !== old) saveRegistry(ownerKey, next);
      return next;
    });
  }, [ownerKey, preview]);

  // Agents this server holds keys for (the shared default, plus managed ones when signed in).
  const loadServerAgents = useCallback(async () => {
    if (preview) {
      setServerAgents(preview.serverAgents);
      setAiEnabled(preview.aiEnabled);
      return;
    }
    try {
      const res = hasSession() ? await authFetch("/api/agents") : await fetch("/api/agents");
      const data = await res.json();
      if (!res.ok) return setServerError(data.error ?? "Couldn't load agents.");
      setServerAgents(data.agents);
      setAiEnabled(data.aiEnabled);
      setStorage(Boolean(data.storage));
      setVoiceEnabled(Boolean(data.voiceEnabled));
      setInvoiceEnabled(Boolean(data.invoiceEnabled));
    } catch {
      setServerError("Couldn't reach the app's server.");
    }
  }, [preview, authFetch, hasSession]);

  useEffect(() => {
    const t = setTimeout(loadServerAgents, 0);
    return () => clearTimeout(t);
  }, [loadServerAgents, ownerKey, signedIn]);

  // Saved activity for this wallet (newest 100 entries, all agents).
  const loadSaved = useCallback(async () => {
    if (!syncReady || !hasSession()) return;
    try {
      const res = await authFetch("/api/activity?limit=100");
      const data = await res.json();
      if (res.ok && data.enabled) setSaved((data.entries as SavedActivity[]).map(fromSaved));
    } catch {
      /* history stays as it is */
    }
  }, [syncReady, authFetch, hasSession]);

  useEffect(() => {
    const t = setTimeout(loadSaved, 0);
    return () => clearTimeout(t);
  }, [loadSaved, ownerKey]);

  // Names and colors saved on the server win over this browser's; local-only ones are uploaded
  // by the sync effect below.
  useEffect(() => {
    if (!syncReady || !ownerKey || registryOwner !== ownerKey || namesLoadedFor === ownerKey) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await authFetch("/api/agent-names");
        const data = await res.json();
        if (cancelled || !res.ok || !data.enabled) return;
        const remote = data.names as { agent: string; name: string; color: string; kind: AgentKind }[];
        syncedNames.current = new Map(remote.map((n) => [n.agent, JSON.stringify([n.name, n.color, n.kind])]));
        updateRegistry((old) => {
          const next = old.map((e) => {
            const r = remote.find((n) => n.agent === e.address);
            return r ? { ...e, name: r.name, color: r.color } : e;
          });
          for (const r of remote) {
            if (!next.some((e) => e.address === r.agent)) next.push({ address: r.agent, name: r.name, color: r.color, kind: r.kind });
          }
          return next;
        });
        setNamesLoadedFor(ownerKey);
      } catch {
        /* keep local names */
      }
    })();
    return () => { cancelled = true; };
  }, [syncReady, ownerKey, registryOwner, namesLoadedFor, authFetch, updateRegistry]);

  useEffect(() => {
    if (!syncReady || namesLoadedFor !== ownerKey) return;
    const synced = syncedNames.current;
    for (const e of registry) {
      const value = JSON.stringify([e.name, e.color, e.kind]);
      if (synced.get(e.address) === value) continue;
      synced.set(e.address, value);
      authFetch("/api/agent-names", {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ agent: e.address, name: e.name, color: e.color, kind: e.kind }),
      }).catch(() => synced.delete(e.address));
    }
    for (const address of [...synced.keys()]) {
      if (registry.some((e) => e.address === address)) continue;
      synced.delete(address);
      authFetch(`/api/agent-names?agent=${encodeURIComponent(address)}`, { method: "DELETE" }).catch(() => {});
    }
  }, [registry, syncReady, namesLoadedFor, ownerKey, authFetch]);

  // Every leash this wallet owns, straight from the chain (owner is the first field).
  const refresh = useCallback(async () => {
    if (preview) { setLeashes([...preview.leashes]); return; }
    if (!publicKey) return;
    try {
      const program = readOnlyProgram(connection);
      const accounts = await connection.getProgramAccounts(PROGRAM_ID, {
        filters: [{ memcmp: { offset: 8, bytes: publicKey.toBase58() } }],
      });
      const now = Math.floor(Date.now() / 1000);
      const sizes = [...new Set(accounts.map((a) => a.account.data.length))];
      const rents = Object.fromEntries(await Promise.all(sizes.map(async (n) => [n, await connection.getMinimumBalanceForRentExemption(n)])));
      const states: LeashState[] = accounts.map(({ pubkey, account }) => {
        const { account: decoded, legacy } = decodeLeash(program, account.data);
        return { address: pubkey, account: decoded, legacy, balance: account.lamports, rentMin: rents[account.data.length], now };
      });
      setLeashes(states);
    } catch (err) {
      console.error("refresh failed", err);
    }
  }, [connection, publicKey, preview]);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, 6000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [refresh]);

  // Every agent with a leash, every server agent and every saved name, merged into one list.
  useEffect(() => {
    if (!ownerKey || leashes === null) return;
    const t = setTimeout(() => updateRegistry((old) => {
      let next = old;
      const kindOf = (address: string): AgentKind =>
        serverAgents.find((s) => s.address === address)?.kind ?? "external";
      for (const l of leashes) next = addEntry(next, l.account.agent.toBase58(), "", kindOf(l.account.agent.toBase58()));
      for (const s of serverAgents) if (s.kind === "managed") next = addEntry(next, s.address, "", "managed");
      if (next.length === 0 && serverAgents[0]) next = addEntry(next, serverAgents[0].address, "Agent 1", "default");
      return next;
    }), 0);
    return () => clearTimeout(t);
  }, [ownerKey, leashes, serverAgents, updateRegistry]);

  const agents: AgentView[] = useMemo(() => registry.map((e) => ({
    ...e,
    leash: leashes?.find((l) => l.account.agent.toBase58() === e.address) ?? null,
    fee: fees[e.address] ?? serverAgents.find((s) => s.address === e.address)?.balance ?? null,
  })), [registry, leashes, fees, serverAgents]);

  const current = agents.find((a) => a.address === selected) ?? agents[0] ?? null;

  // Fee balances of the agent keys (they pay their own transaction fees).
  useEffect(() => {
    if (preview || agents.length === 0) return;
    const keys = agents.map((a) => new PublicKey(a.address));
    const t = setTimeout(() => {
      connection.getMultipleAccountsInfo(keys).then((infos) => {
        setFees(Object.fromEntries(infos.map((info, i) => [keys[i].toBase58(), info?.lamports ?? 0])));
      }).catch(() => {});
    }, 0);
    return () => clearTimeout(t);
  }, [connection, preview, agents.length, leashes]); // eslint-disable-line react-hooks/exhaustive-deps

  const program = useMemo(
    () => (anchorWallet ? walletProgram(new AnchorProvider(connection, anchorWallet, { commitment: "confirmed" })) : null),
    [connection, anchorWallet],
  );

  const addLog = useCallback((agent: AgentView | null, entry: Omit<LogEntry, "id" | "at" | "agent" | "group"> & { group?: LogEntry["group"] }) => {
    setLog((old) => [{
      group: "owner", ...entry, id: `local-${Date.now()}-${Math.random()}`, at: Date.now(), agent: agent?.address,
    }, ...old]);
  }, []);

  // The server reads the transaction from the chain before saving it; only with a session,
  // so a deposit never triggers an extra sign-in prompt.
  const reportOwnerTx = useCallback(async (agent: AgentView, signature: string) => {
    if (!syncReady || !hasSession()) return;
    try {
      await authFetch("/api/activity", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ agent: agent.address, signature }),
      });
      await loadSaved();
    } catch {
      /* stays in the session log */
    }
  }, [syncReady, hasSession, authFetch, loadSaved]);

  async function run(agent: AgentView, label: string, send: () => Promise<string>) {
    if (process.env.NODE_ENV === "development" && preview) return addLog(agent, { label, result: "failed", detail: "Preview mode: nothing was sent." });
    setBusy(label);
    try {
      const signature = await send();
      addLog(agent, { label, result: "ok", signature });
      reportOwnerTx(agent, signature);
    } catch (err) {
      console.error(label, err);
      addLog(agent, { label, result: "failed", detail: friendlyError(err), signature: (err as { signature?: string }).signature });
    } finally {
      setBusy(null);
      refresh();
    }
  }

  // --- Owner instructions for one agent's leash ---
  const actionsFor = (agent: AgentView) => {
    const owner = publicKey!;
    const agentKey = new PublicKey(agent.address);
    const leash = findLeashAddress(owner, agentKey);
    return {
      create: (r: Rules) => run(agent, "Create leash", () =>
        program!.methods.createLeash(agentKey, r.dailyLimit, r.perTxLimit, r.allowlist)
          .accountsPartial({ owner, leash, systemProgram: SystemProgram.programId }).rpc()),
      update: (r: Rules) => run(agent, "Update rules", () =>
        program!.methods.updateRules(r.dailyLimit, r.perTxLimit, r.allowlist).accountsPartial({ owner, leash }).rpc()),
      setPaused: (paused: boolean) => run(agent, paused ? "Pause" : "Unpause", () =>
        program!.methods.setPaused(paused).accountsPartial({ owner, leash }).rpc()),
      deposit: (sol: string) => run(agent, `Deposit ${sol} SOL`, () =>
        program!.methods.deposit(solToLamports(sol)).accountsPartial({ owner, leash, systemProgram: SystemProgram.programId }).rpc()),
      withdraw: (sol: string) => run(agent, `Withdraw ${sol} SOL`, () =>
        program!.methods.withdraw(solToLamports(sol)).accountsPartial({ owner, leash }).rpc()),
      upgrade: () => run(agent, "Upgrade leash", () =>
        program!.methods.upgradeLeash().accountsPartial({ owner, leash, systemProgram: SystemProgram.programId }).rpc()),
      close: () => {
        if (!confirm(`Close ${agent.name}'s leash? Its SOL goes back to your wallet and its rules are deleted.`)) return;
        run(agent, "Close leash", () => program!.methods.closeLeash().accountsPartial({ owner, leash }).rpc());
      },
      fundFees: () => run(agent, `Send ${FEE_TOP_UP} SOL for fees`, async () => {
        const tx = new Transaction().add(SystemProgram.transfer({
          fromPubkey: owner, toPubkey: agentKey, lamports: BigInt(solToLamports(FEE_TOP_UP).toString()),
        }));
        const sig = await wallet.sendTransaction(tx, connection);
        await connection.confirmTransaction(sig, "confirmed");
        return sig;
      }),
    };
  };

  // Pause every active agent (or resume every paused one) with one wallet approval.
  async function setAllPaused(paused: boolean) {
    const targets = agents.filter((a) => a.leash && !a.leash.legacy && a.leash.account.paused !== paused);
    if (targets.length === 0) return;
    const label = paused ? "Pause" : "Unpause";
    const allLabel = paused ? "Pause all agents" : "Resume all agents";
    if (process.env.NODE_ENV === "development" && preview) {
      targets.forEach((a) => addLog(a, { label, result: "failed", detail: "Preview mode: nothing was sent." }));
      return;
    }
    if (!wallet.signAllTransactions) return;
    setBusy(allLabel);
    try {
      const owner = publicKey!;
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const txs = await Promise.all(targets.map(async (a) => {
        const tx = await program!.methods.setPaused(paused)
          .accountsPartial({ owner, leash: findLeashAddress(owner, new PublicKey(a.address)) }).transaction();
        tx.feePayer = owner;
        tx.recentBlockhash = blockhash;
        return tx;
      }));
      const signed = await wallet.signAllTransactions(txs);
      await Promise.all(signed.map(async (tx, i) => {
        try {
          const sig = await connection.sendRawTransaction(tx.serialize());
          await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
          addLog(targets[i], { label: `${label} (${allLabel.toLowerCase()})`, result: "ok", signature: sig });
          reportOwnerTx(targets[i], sig);
        } catch (err) {
          addLog(targets[i], { label: `${label} (${allLabel.toLowerCase()})`, result: "failed", detail: friendlyError(err) });
        }
      }));
    } catch (err) {
      addLog(null, { label: allLabel, result: "failed", detail: friendlyError(err) });
    } finally {
      setBusy(null);
      refresh();
    }
  }

  async function addAgent(a: NewAgent) {
    if (a.kind === "external") {
      updateRegistry((r) => addEntry(r, a.address!, a.name, "external"));
      setSelected(a.address!);
      return;
    }
    if (process.env.NODE_ENV === "development" && preview) throw new Error("Preview mode: agents are not created.");
    setBusy("Add agent");
    try {
      const res = await authFetch("/api/agents", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not create the agent.");
      updateRegistry((r) => addEntry(r, data.address, a.name, "managed"));
      setSelected(data.address);
      await loadServerAgents();
    } catch (err) {
      throw new Error(friendlyError(err));
    } finally {
      setBusy(null);
    }
  }

  function onAgentResult(agent: AgentView, report: PayReport) {
    addLog(agent, {
      label: `Agent: ${report.label}`,
      group: "payment",
      result: report.ok ? "ok" : report.blocked ? "blocked" : "failed",
      signature: report.signature,
      detail: report.ok ? undefined : report.blocked ? `Blocked by Leash: ${report.blocked.msg}` : report.error,
    });
    setTimeout(loadSaved, 1500); // the server saves agent payments itself
    setReports((r) => ({ ...r, [agent.address]: report }));
    if (report.ok || report.blocked) setEvents((e) => ({ ...e, [agent.address]: { id: Date.now(), kind: report.ok ? "pay" : "block" } }));
    if (preview) setPreviewTick((t) => t + 1);
    refresh();
  }

  const activityStatus = !storage || preview ? undefined
    : signedIn ? "Saved history: visible on any device where you sign in with this wallet."
    : "Sign in with your wallet to see the saved history and your agent names from other devices.";
  const activityAction = storage && !preview && !signedIn ? (
    <button onClick={() => signIn().catch((err) => addLog(null, { label: "Sign in", result: "failed", detail: friendlyError(err) }))}
      className="text-sm text-green underline underline-offset-2">Sign in</button>
  ) : undefined;

  const tour = <GuidedTour open={tourOpen} onClose={() => setTourOpen(false)} />;
  const tourLink = (
    <button onClick={() => setTourOpen(true)} className="text-sm text-muted underline underline-offset-2 hover:text-fg">
      Show the tour again
    </button>
  );

  // --- No wallet connected ---
  if (!publicKey) {
    return (
      <div className="space-y-10 pt-4">
        <LeashStage
          mode="loose" tension={0} label="The leash lies loose: no wallet connected yet."
          vault={{ title: "Your vault", value: "No wallet" }}
          agent={{ title: "Your agents", value: "…" }}
          cordText="Connect a wallet to pick up the leash"
        />
        <section className="max-w-xl">
          <h1 className="text-2xl font-semibold tracking-tight">Connect your wallet to start</h1>
          <p className="mt-2 text-muted">
            Use Phantom set to <span className="text-fg">Devnet</span> (Settings, Developer settings, Testnet mode).
            Then put one or more agents on a leash, each with its own rules.
          </p>
          <div className="mt-5"><WalletButton /></div>
          {serverError && <p className="mt-4 text-sm text-danger">{serverError}</p>}
          <div className="mt-6">{tourLink}</div>
        </section>
        {tour}
      </div>
    );
  }

  const activeCount = agents.filter((a) => a.leash && !a.leash.account.paused).length;
  const canPause = agents.some((a) => a.leash && !a.leash.legacy && !a.leash.account.paused);
  const canResume = agents.some((a) => a.leash && !a.leash.legacy && a.leash.account.paused);
  const stageAgents = agents.map((a) => ({
    address: a.address, name: a.name, color: a.color,
    tension: a.leash ? tension(a.leash) : 0,
    paused: Boolean(a.leash?.account.paused),
    leashed: Boolean(a.leash),
    event: events[a.address] ?? null,
  }));

  return (
    <div className="space-y-8 pt-4">
      {process.env.NODE_ENV === "development" && preview && (
        <p className="rounded-lg border border-line px-3 py-2 text-sm text-muted">
          Preview mode with sample data (local development only). Nothing here is on the blockchain.
        </p>
      )}

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Your agents</h1>
          <p className="mt-1 text-muted">
            {agents.length} agent{agents.length === 1 ? "" : "s"}, {activeCount} active. One rope per agent, each with its own rules.
          </p>
        </div>
        <div data-tour="agent-actions" className="flex flex-wrap gap-2">
          <Button onClick={() => setAddOpen(true)} disabled={busy !== null}>Add agent</Button>
          <Button variant="danger" onClick={() => setAllPaused(true)} disabled={busy !== null || !canPause}>Pause all agents</Button>
          <Button variant="quiet" onClick={() => setAllPaused(false)} disabled={busy !== null || !canResume}>Resume all agents</Button>
        </div>
      </header>

      <div data-tour="leash" className="relative overflow-hidden rounded-3xl border border-line bg-panel">
        <div className="aurora grid-texture pointer-events-none absolute inset-0 opacity-80" />
        <AgentsStage agents={stageAgents} selected={current?.address ?? null} onSelect={setSelected}
          label={`Your vault with ${agents.length} agents on separate ropes.`} />
      </div>

      {/* Agent switcher: color + name, always visible */}
      <nav data-tour="agents" aria-label="Agents" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {agents.map((a) => {
          const on = current?.address === a.address;
          return (
            <button key={a.address} onClick={() => setSelected(a.address)} aria-current={on ? "true" : undefined}
              className={`flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm transition-colors ${on ? "bg-panel text-fg" : "border-line text-muted hover:text-fg"}`}
              style={on ? { borderColor: a.color } : undefined}>
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: a.color }} aria-hidden="true" />
              <span className="font-medium">{a.name}</span>
              <span className="text-xs text-muted">
                {!a.leash ? "no leash" : a.leash.account.paused ? "paused" : a.leash.legacy ? "upgrade needed" : `${lamportsToSol(spentLast24h(a.leash))} / ${lamportsToSol(a.leash.account.dailyLimit)} SOL`}
              </span>
            </button>
          );
        })}
      </nav>

      {busy && <p className="text-center text-sm text-muted" role="status">{busy}: approve it in Phantom, then wait a few seconds for devnet.</p>}
      {leashes === null && <p className="text-muted">Looking for your leashes on devnet…</p>}

      {current && (
        <AgentDetail
          key={current.address}
          agent={current}
          aiEnabled={aiEnabled}
          voiceEnabled={voiceEnabled}
          invoiceEnabled={invoiceEnabled}
          busy={busy !== null}
          log={mergeActivity(saved.filter((l) => l.agent === current.address), log.filter((l) => l.agent === current.address))}
          activityStatus={activityStatus}
          activityAction={activityAction}
          markUnsaved={syncReady}
          lastReport={reports[current.address] ?? null}
          onDismissReport={() => setReports((r) => ({ ...r, [current.address]: null }))}
          onRename={(name) => updateRegistry((r) => r.map((e) => (e.address === current.address ? { ...e, name: cleanName(name) || e.name } : e)))}
          onRemove={() => { updateRegistry((r) => r.filter((e) => e.address !== current.address)); setSelected(null); }}
          actions={actionsFor(current)}
          onAgentResult={(rep) => onAgentResult(current, rep)}
          payOverride={preview ? (recipient, amount) => preview.pay(current.address, recipient, amount) : undefined}
          understandOverride={preview?.understand}
        />
      )}

      {log.some((l) => !l.agent) && <ActivityLog entries={log.filter((l) => !l.agent)} title="Other activity" />}
      <div>{tourLink}</div>
      <AddAgentDialog open={addOpen} onClose={() => setAddOpen(false)} onAdd={addAgent} busy={busy !== null}
        known={agents.map((a) => a.address)} owner={ownerKey} />
      {tour}
    </div>
  );
}
