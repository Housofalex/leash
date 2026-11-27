"use client";
// The agent side: a chat box where you ask the agent to pay, a confirm step,
// and the "Try to overspend" demo that shows Leash blocking the agent.
import { Keypair, type PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { useState, type FormEvent } from "react";
import { lamportsToSol, shortAddress, solToLamports, type LeashErrorInfo } from "@/lib/leash";
import type { PaymentIntent } from "@/lib/parseRequest";
import type { LogEntry } from "./ActivityLog";
import { effectiveSpent, spendable, type LeashState } from "./LeashStatus";
import { Button, Card, TxLink } from "./ui";

// What /api/agent/pay sends back.
type PayResult = { ok: boolean; signature?: string; blocked?: LeashErrorInfo | null; error?: string };

// One message in the chat.
type ChatItem =
  | { kind: "you"; text: string }
  | { kind: "agent"; text: string }
  | { kind: "result"; label: string; result: PayResult };

export default function AgentPanel({ owner, leash, aiEnabled, onPaid }: {
  owner: PublicKey; leash: LeashState; aiEnabled: boolean;
  onPaid: (entry: Omit<LogEntry, "id" | "time">) => void;
}) {
  const [text, setText] = useState("");
  const [chat, setChat] = useState<ChatItem[]>([]);
  const [intent, setIntent] = useState<PaymentIntent | null>(null); // waiting for "Confirm"
  const [busy, setBusy] = useState<string | null>(null);
  const [lastBlock, setLastBlock] = useState<{ result: PayResult; label: string } | null>(null);

  const say = (item: ChatItem) => setChat((c) => [...c, item]);

  // Step 1: send the typed request to the server, which reads it (AI or fallback).
  async function ask(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    const message = text.trim();
    say({ kind: "you", text: message });
    setText("");
    setIntent(null);
    setBusy("Thinking…");
    try {
      const res = await fetch("/api/agent/understand", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: message }),
      });
      const data = await res.json();
      if (data.error) say({ kind: "agent", text: data.error });
      else setIntent(data as PaymentIntent);
    } catch {
      say({ kind: "agent", text: "I could not reach the server." });
    } finally {
      setBusy(null);
    }
  }

  // Step 2: the human confirmed -> the server signs agent_pay; Solana decides.
  async function pay(recipient: string, amountSol: string, label: string) {
    setBusy("Paying… (Solana is checking the rules)");
    setLastBlock(null);
    try {
      const res = await fetch("/api/agent/pay", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ owner: owner.toBase58(), recipient, amountSol }),
      });
      const result: PayResult = await res.json();
      say({ kind: "result", label, result });
      if (result.blocked) setLastBlock({ result, label });
      onPaid({
        label: `Agent: ${label}`,
        ok: result.ok,
        signature: result.signature,
        detail: result.ok ? undefined : result.blocked ? `Blocked by Leash: ${result.blocked.name}` : result.error,
      });
    } catch {
      say({ kind: "agent", text: "I could not reach the server." });
    } finally {
      setBusy(null);
    }
  }

  function confirmIntent() {
    if (!intent) return;
    const i = intent;
    setIntent(null);
    say({ kind: "agent", text: i.explanation });
    pay(i.recipient, i.amountSol, `pay ${i.amountSol} SOL to ${shortAddress(i.recipient)}${i.purpose ? ` (${i.purpose})` : ""}`);
  }

  // --- Demo moment: deliberately break the rules ---
  const perTx = leash.account.perTxLimit;
  const remainingToday = BN.max(new BN(0), leash.account.dailyLimit.sub(effectiveSpent(leash)));
  const firstAllowed = leash.account.allowlist[0]?.toBase58();

  function tryOverspend() {
    // Pay MORE than one payment may be: per-tx limit + 0.01 SOL, to an allowed address.
    const amount = lamportsToSol(perTx.add(solToLamports("0.01")));
    const to = firstAllowed ?? Keypair.generate().publicKey.toBase58();
    say({ kind: "you", text: `(demo) Agent, pay ${amount} SOL to ${shortAddress(to)}: more than the ${lamportsToSol(perTx)} SOL per-payment limit!` });
    pay(to, amount, `overspend ${amount} SOL`);
  }
  function tryOverDaily() {
    // A payment that fits the per-tx limit but not what is left for today.
    const amount = lamportsToSol(perTx);
    say({ kind: "you", text: `(demo) Agent, pay ${amount} SOL, but only ${lamportsToSol(remainingToday)} SOL is left today!` });
    pay(firstAllowed!, amount, `over daily limit ${amount} SOL`);
  }
  function tryStranger() {
    // A small payment to a random address that is NOT on the allowlist.
    const stranger = Keypair.generate().publicKey.toBase58();
    say({ kind: "you", text: `(demo) Agent, pay 0.001 SOL to a stranger ${shortAddress(stranger)}` });
    pay(stranger, "0.001", "pay a stranger 0.001 SOL");
  }

  // Warnings shown BEFORE paying (a preview only: the real check happens on Solana).
  const warnings: string[] = [];
  if (intent) {
    let amount: BN | null = null;
    try { amount = solToLamports(intent.amountSol); } catch { /* shown by the server */ }
    if (leash.account.paused) warnings.push("The agent is paused.");
    if (!leash.account.allowlist.some((a) => a.toBase58() === intent.recipient)) warnings.push("This address is not on the allowlist.");
    if (amount && amount.gt(perTx)) warnings.push(`Above the per-payment limit (${lamportsToSol(perTx)} SOL).`);
    else if (amount && amount.gt(remainingToday)) warnings.push(`Only ${lamportsToSol(remainingToday)} SOL is left for today.`);
    else if (amount && amount.gtn(spendable(leash))) warnings.push("The Leash does not hold enough SOL.");
  }

  return (
    <div className="space-y-6">
      {lastBlock && <BlockedBanner result={lastBlock.result} onClose={() => setLastBlock(null)} />}

      <div className="grid gap-6 lg:grid-cols-5">
        <Card title="Talk to your agent" className="lg:col-span-3"
          subtitle={aiEnabled ? "Claude reads your request and explains it. You confirm before anything is paid."
            : "AI is off (no ANTHROPIC_API_KEY): a simple reader finds the amount and address. You confirm before paying."}>
          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {chat.length === 0 && (
              <p className="text-sm text-zinc-500">
                Try: <span className="font-mono text-zinc-300">pay 0.01 SOL to {firstAllowed ? shortAddress(firstAllowed) : "<address>"} for hosting</span>
                {firstAllowed && (
                  <button className="ml-2 text-xs text-emerald-400 underline"
                    onClick={() => setText(`pay 0.01 SOL to ${firstAllowed} for hosting`)}>use this</button>
                )}
              </p>
            )}
            {chat.map((item, i) => <ChatBubble key={i} item={item} />)}
          </div>

          {intent && (
            <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium uppercase tracking-wide text-emerald-400">Confirm payment</span>
                <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-zinc-400">{intent.source === "ai" ? "read by Claude" : "simple reader"}</span>
              </div>
              <p className="mt-2 text-sm text-zinc-100">{intent.explanation}</p>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-zinc-500">Amount</dt><dd className="font-semibold">{intent.amountSol} SOL</dd>
                <dt className="text-zinc-500">To</dt><dd className="break-all font-mono">{intent.recipient}</dd>
                {intent.purpose && (<><dt className="text-zinc-500">For</dt><dd>{intent.purpose}</dd></>)}
              </dl>
              {intent.note && <p className="mt-2 text-xs text-amber-400">{intent.note}</p>}
              {warnings.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs text-amber-300">
                  {warnings.map((w) => <li key={w}>⚠ {w} Leash will probably block this.</li>)}
                </ul>
              )}
              <div className="mt-4 grid grid-cols-2 gap-3">
                <Button onClick={confirmIntent} disabled={busy !== null}>Confirm &amp; pay</Button>
                <Button variant="secondary" onClick={() => setIntent(null)} disabled={busy !== null}>Cancel</Button>
              </div>
            </div>
          )}

          <form onSubmit={ask} className="mt-4 flex gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="pay 0.05 SOL to <address> for hosting"
              className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-sm placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none" />
            <Button type="submit" disabled={busy !== null || !text.trim()}>Ask</Button>
          </form>
          {busy && <p className="mt-2 text-sm text-zinc-400">⏳ {busy}</p>}
        </Card>

        <Card title="Demo: break the rules" className="lg:col-span-2"
          subtitle="The agent tries to cheat. The Solana program refuses: no code on this server can override it.">
          <Button variant="danger" className="h-14 w-full text-base" onClick={tryOverspend} disabled={busy !== null}>
            🚨 Try to overspend
          </Button>
          <p className="mt-2 text-xs text-zinc-500">Pays {lamportsToSol(perTx.add(solToLamports("0.01")))} SOL: just over the {lamportsToSol(perTx)} SOL per-payment limit.</p>
          <div className="mt-4 grid gap-2">
            <Button variant="secondary" onClick={tryStranger} disabled={busy !== null}>Pay a stranger (not on allowlist)</Button>
            <Button variant="secondary" onClick={tryOverDaily} disabled={busy !== null || !firstAllowed || remainingToday.gte(perTx)}>
              Go over today&apos;s limit
            </Button>
            {firstAllowed && remainingToday.gte(perTx) && (
              <p className="text-xs text-zinc-500">
                Unlocks when less than {lamportsToSol(perTx)} SOL is left today ({lamportsToSol(remainingToday)} SOL left now). Make a few payments first.
              </p>
            )}
            <p className="text-xs text-zinc-500">Pause the agent above, then try any payment to see <b>Paused</b>.</p>
          </div>
        </Card>
      </div>
    </div>
  );
}

// One line in the chat.
function ChatBubble({ item }: { item: ChatItem }) {
  if (item.kind === "you") return <div className="ml-8 rounded-xl bg-zinc-800 p-3 text-sm">{item.text}</div>;
  if (item.kind === "agent") return <div className="mr-8 rounded-xl border border-zinc-800 p-3 text-sm text-zinc-300">🤖 {item.text}</div>;
  const { result } = item;
  return (
    <div className={`mr-8 rounded-xl border p-3 text-sm ${result.ok ? "border-emerald-500/40 bg-emerald-500/5" : "border-rose-500/40 bg-rose-500/5"}`}>
      {result.ok ? "✅ Paid" : result.blocked ? `🛑 Blocked by Leash (${result.blocked.name})` : `✕ Failed: ${result.error}`}
      <span className="text-zinc-400">: {item.label}</span>
      {result.signature && <div className="mt-1"><TxLink signature={result.signature} /></div>}
    </div>
  );
}

// Friendly explanation for each rule.
const REASONS: Record<string, string> = {
  OverTxLimit: "One single payment was bigger than the per-transaction limit you set.",
  OverDailyLimit: "This payment would push today's total over your daily limit.",
  RecipientNotAllowed: "The agent tried to pay an address that is not on your allowlist.",
  Paused: "You paused the agent, so it cannot pay anyone right now.",
  InsufficientFunds: "The Leash does not hold enough SOL for this payment.",
};

// The big "Blocked by Leash" message: the demo moment.
function BlockedBanner({ result, onClose }: { result: PayResult; onClose: () => void }) {
  const reason = result.blocked!;
  return (
    <div role="alert" className="relative overflow-hidden rounded-2xl border-2 border-rose-500 bg-gradient-to-br from-rose-600/30 to-zinc-950 p-6 text-center sm:p-8">
      <button onClick={onClose} className="absolute right-3 top-3 text-zinc-400 hover:text-white" aria-label="Close">✕</button>
      <div className="text-5xl sm:text-6xl">🛑</div>
      <h2 className="mt-3 text-2xl font-extrabold tracking-tight sm:text-4xl">Blocked by Leash</h2>
      <p className="mt-2 inline-block rounded-full bg-rose-500/20 px-3 py-1 font-mono text-sm text-rose-200">{reason.name}</p>
      <p className="mx-auto mt-3 max-w-xl text-zinc-200">{REASONS[reason.name] ?? reason.msg}</p>
      <p className="mx-auto mt-1 max-w-xl text-sm text-zinc-400">
        The Solana program rejected the agent&apos;s transaction. No SOL left the Leash.
      </p>
      {result.signature && (
        <p className="mt-4 text-sm text-zinc-300">See the rejected transaction on Solana: <TxLink signature={result.signature} /></p>
      )}
    </div>
  );
}
