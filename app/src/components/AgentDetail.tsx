"use client";
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { useMemo, useState } from "react";
import { explorerAddress, lamportsToSol, shortAddress } from "@/lib/leash";
import { whenPhrase } from "@/lib/time";
import type { AgentEntry } from "@/lib/agentRegistry";
import type { LogEntry } from "@/lib/activity";
import ActivityLog from "./ActivityLog";
import AgentPanel, { type PayReport, type PayResult } from "./AgentPanel";
import { BlockedNotice, blockSentence } from "./LeashStage";
import { nextRelease, remaining24h, spendable, spentLast24h, tension, type LeashState } from "./LeashStatus";
import RulesForm, { type Rules } from "./RulesForm";
import { Address, Button, Field, Row, Section } from "./ui";

export type AgentView = AgentEntry & { leash: LeashState | null; fee: number | null };

type Props = {
  agent: AgentView;
  aiEnabled: boolean;
  voiceEnabled?: boolean;
  invoiceEnabled?: boolean;
  busy: boolean;
  log: LogEntry[];
  activityStatus?: React.ReactNode;
  activityAction?: React.ReactNode;
  markUnsaved?: boolean;
  lastReport: PayReport | null;
  onDismissReport: () => void;
  onRename: (name: string) => void;
  onRemove: () => void;
  actions: {
    create: (r: Rules) => void;
    update: (r: Rules) => void;
    setPaused: (paused: boolean) => void;
    deposit: (sol: string) => void;
    withdraw: (sol: string) => void;
    close: () => void;
    upgrade: () => void;
    fundFees: () => void;
  };
  onAgentResult: (report: PayReport) => void;
  payOverride?: (recipient: string, amountSol: string) => Promise<PayResult>;
  understandOverride?: (text: string) => Promise<unknown>;
};

const KIND_LABEL = {
  default: "App agent (shared demo key on this server)",
  managed: "App-managed agent (key on this server, only usable by your wallet)",
  external: "External agent (runs elsewhere with its own key)",
};

export default function AgentDetail(p: Props) {
  const { agent, actions, busy } = p;
  const leash = agent.leash;
  const [amount, setAmount] = useState("0.2");
  const [editingRules, setEditingRules] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(agent.name);
  const serverAgent = agent.kind !== "external";
  const agentKey = useMemo(() => new PublicKey(agent.address), [agent.address]);
  const dot = <span className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ background: agent.color }} aria-hidden="true" />;

  const spentPct = leash ? Math.round(tension(leash) * 100) : 0;
  const release = leash ? nextRelease(leash) : null;

  return (
    <section aria-label={`Agent ${agent.name}`} className="overflow-hidden rounded-3xl border border-line">
      <div className="h-1.5" style={{ background: agent.color }} />
      <div className="space-y-10 p-5 sm:p-8">
        {/* Header: who this is */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            {renaming ? (
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); p.onRename(nameDraft); setRenaming(false); }}>
                <label htmlFor="agent-name" className="sr-only">Agent name</label>
                <input id="agent-name" value={nameDraft} maxLength={32} onChange={(e) => setNameDraft(e.target.value)} autoFocus
                  className="h-10 rounded-lg border border-line bg-panel px-3 text-fg focus:border-green focus:outline-none" />
                <Button type="submit">Save</Button>
                <Button type="button" variant="quiet" onClick={() => setRenaming(false)}>Cancel</Button>
              </form>
            ) : (
              <h2 className="flex items-center gap-3 text-2xl font-semibold tracking-tight sm:text-3xl">
                {dot}<span className="truncate">{agent.name}</span>
                <button onClick={() => { setNameDraft(agent.name); setRenaming(true); }}
                  className="text-sm font-normal text-muted underline underline-offset-2 hover:text-fg">Rename</button>
              </h2>
            )}
            <p className="mt-1 text-sm text-muted">{KIND_LABEL[agent.kind]}</p>
            <div className="mt-1"><Address value={agent.address} /></div>
          </div>
          {leash && (
            leash.account.paused
              ? <Button onClick={() => actions.setPaused(false)} disabled={busy}>Unpause {agent.name}</Button>
              : <Button variant="quiet" onClick={() => actions.setPaused(true)} disabled={busy}>Pause {agent.name}</Button>
          )}
        </div>

        {p.lastReport?.blocked && leash && (
          <BlockedNotice
            reason={p.lastReport.blocked.name}
            sentence={`${agent.name}: ${blockSentence(p.lastReport.blocked.name, {
              amount: p.lastReport.amountSol,
              perTx: lamportsToSol(leash.account.perTxLimit),
              remaining: lamportsToSol(remaining24h(leash)),
              recipient: shortAddress(p.lastReport.recipient),
            })}`}
            signature={p.lastReport.signature}
            onClose={p.onDismissReport}
          />
        )}

        {leash?.legacy && (
          <div role="alert" className="rounded-2xl border border-[#ffb547]/60 bg-[#ffb547]/10 p-5">
            <p className="text-lg font-semibold">Upgrade {agent.name}&apos;s leash</p>
            <p className="mt-1 max-w-prose text-sm text-muted">
              Leash now enforces a rolling 24-hour limit: {agent.name} can never spend more than the daily limit in any
              24 hours. This leash was created before that change, so {agent.name} cannot pay until it is upgraded.
              Upgrading keeps its rules and SOL and costs about 0.0015 SOL of extra rent. Alternatively, close it and create a new one.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button onClick={actions.upgrade} disabled={busy}>Upgrade leash</Button>
              <Button variant="quiet" onClick={actions.close} disabled={busy}>Close and recreate instead</Button>
            </div>
          </div>
        )}

        {!leash ? (
          <div>
            <h3 className="text-xl font-semibold">Put {agent.name} on a leash</h3>
            <p className="mt-2 max-w-prose text-muted">
              Set three rules for <span className="text-fg">{agent.name}</span>. Solana refuses any payment that breaks them.
              Each agent has its own leash account with its own rules and its own SOL.
            </p>
            <div className="mt-6">
              <RulesForm initialDaily="0.5" initialPerTx="0.1" initialAllowlist={[]} submitLabel={`Create leash for ${agent.name}`}
                busy={busy} onSubmit={actions.create} />
            </div>
            {serverAgent && <FeeNote agent={agent} busy={busy} onFund={actions.fundFees} />}
            {agent.kind === "external" && (
              <button onClick={p.onRemove} className="mt-6 text-sm text-muted underline underline-offset-2 hover:text-danger">
                Remove {agent.name} from this list
              </button>
            )}
          </div>
        ) : (
          <>
            {/* At a glance */}
            <div className="grid gap-4 sm:grid-cols-3">
              <Stat label={`${agent.name} can spend`} value={`${lamportsToSol(spendable(leash))} SOL`} />
              <Stat label="Spent in the last 24 hours" value={`${lamportsToSol(spentLast24h(leash))} of ${lamportsToSol(leash.account.dailyLimit)} SOL`} />
              <Stat label="Status" value={leash.account.paused ? <span className="text-danger">Paused</span> : "Active"} />
            </div>
            <div>
              <div className="h-2 overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full transition-[width]" style={{ width: `${spentPct}%`, background: agent.color }} />
              </div>
              <p className="mt-2 text-xs text-muted">
                {spentPct}% of the rolling 24-hour limit used.
                {release && !leash.legacy ? ` Next ${lamportsToSol(release.amount)} SOL frees up ${whenPhrase(release.at)}.` : ""}
              </p>
            </div>

            <div className="grid gap-12 lg:grid-cols-3">
              <div className="lg:col-span-2">
                {serverAgent ? (
                  <AgentPanel agent={agentKey} leash={leash} aiEnabled={p.aiEnabled} voiceEnabled={p.voiceEnabled} invoiceEnabled={p.invoiceEnabled}
                    onResult={p.onAgentResult} payOverride={p.payOverride} understandOverride={p.understandOverride} />
                ) : (
                  <Section title={`How ${agent.name} pays`}>
                    <p className="text-sm text-muted">
                      {agent.name} runs outside this app and signs <span className="font-mono text-fg">agent_pay</span> with its own key.
                      The rules on the right still apply to every payment it makes; Solana enforces them.
                    </p>
                  </Section>
                )}
              </div>
              <aside className="space-y-10">
                <Section title={`Rules for ${agent.name}`} tour="rules" action={
                  <button onClick={() => setEditingRules((e) => !e)} className="text-sm text-green underline underline-offset-2">
                    {editingRules ? "Cancel" : "Edit"}
                  </button>
                }>
                  {editingRules ? (
                    <RulesForm
                      initialDaily={lamportsToSol(leash.account.dailyLimit)}
                      initialPerTx={lamportsToSol(leash.account.perTxLimit)}
                      initialAllowlist={leash.account.allowlist.map((a) => a.toBase58())}
                      submitLabel={`Save rules for ${agent.name}`} busy={busy}
                      onSubmit={(r) => { actions.update(r); setEditingRules(false); }} />
                  ) : (
                    <>
                      <dl>
                        <Row label="Daily limit">{lamportsToSol(leash.account.dailyLimit)} SOL</Row>
                        <Row label="Per payment">{lamportsToSol(leash.account.perTxLimit)} SOL</Row>
                      </dl>
                      <h4 className="mt-5 text-sm text-muted">{agent.name} may pay ({leash.account.allowlist.length} of 10)</h4>
                      {leash.account.allowlist.length === 0 ? (
                        <p className="mt-1 text-sm text-fg">Nobody yet. Add addresses with Edit.</p>
                      ) : (
                        <ul className="mt-2 space-y-1.5">
                          {leash.account.allowlist.map((a) => <li key={a.toBase58()}><Address value={a.toBase58()} short /></li>)}
                        </ul>
                      )}
                    </>
                  )}
                </Section>

                <Section title={`Money for ${agent.name}`} intro="Each agent has its own leash account. Deposit or withdraw here.">
                  <Field label="Amount in SOL" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  <div className="mt-3 flex gap-3">
                    <Button onClick={() => actions.deposit(amount)} disabled={busy} className="flex-1">Deposit</Button>
                    <Button variant="quiet" onClick={() => actions.withdraw(amount)} disabled={busy} className="flex-1">Withdraw</Button>
                  </div>
                  <p className="mt-3 text-xs text-muted">The leash keeps {lamportsToSol(leash.rentMin)} SOL as Solana rent.</p>
                  {serverAgent && <FeeNote agent={agent} busy={busy} onFund={actions.fundFees} />}
                </Section>

                <section className="space-y-2 border-t border-line pt-6 text-sm text-muted">
                  <p>
                    Leash account{" "}
                    <a href={explorerAddress(leash.address.toBase58())} target="_blank" rel="noreferrer"
                      className="font-mono text-xs text-green underline underline-offset-2">{shortAddress(leash.address)} ↗</a>
                  </p>
                  <button onClick={actions.close} disabled={busy} className="underline underline-offset-2 hover:text-danger">
                    Close {agent.name}&apos;s leash and get its SOL back
                  </button>
                </section>
              </aside>
            </div>
          </>
        )}

        <ActivityLog entries={p.log} title={`Activity for ${agent.name}`}
          status={p.activityStatus} action={p.activityAction} markUnsaved={p.markUnsaved} />
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-panel/60 p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className="tabular mt-1 font-mono text-lg">{value}</div>
    </div>
  );
}

function FeeNote({ agent, busy, onFund }: { agent: AgentView; busy: boolean; onFund: () => void }) {
  const low = agent.fee !== null && new BN(agent.fee).lt(new BN(10_000_000));
  return (
    <div className="mt-4 rounded-2xl border border-line p-4 text-sm">
      <p className="text-muted">
        Network fees: {agent.name} pays its own transaction fees from its key&apos;s balance:{" "}
        <span className={low ? "text-danger" : "text-fg"}>{agent.fee === null ? "…" : `${lamportsToSol(agent.fee)} SOL`}</span>.
      </p>
      <Button variant="quiet" className="mt-3" onClick={onFund} disabled={busy}>Send 0.05 SOL for fees</Button>
    </div>
  );
}
