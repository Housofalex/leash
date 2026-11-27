"use client";
// The agent side: a chat box where you ask the agent to pay, a confirm step,
// and "Test the leash" buttons that make the agent try to break the rules.
// Every result is reported to the dashboard, which plays it on the leash.
import { Keypair, type PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { useState, type FormEvent } from "react";
import { lamportsToSol, shortAddress, solToLamports, type LeashErrorInfo } from "@/lib/leash";
import type { PaymentIntent } from "@/lib/parseRequest";
import { effectiveSpent, spendable, type LeashState } from "./LeashStatus";
import { Button, Section, TxLink } from "./ui";

// What /api/agent/pay sends back.
export type PayResult = { ok: boolean; signature?: string; blocked?: LeashErrorInfo | null; error?: string };
// What we tell the dashboard after each payment attempt.
export type PayReport = PayResult & { label: string; amountSol: string; recipient: string };

// One message in the chat.
type ChatItem =
  | { kind: "you"; text: string }
  | { kind: "agent"; text: string }
  | { kind: "result"; label: string; result: PayResult };

export default function AgentPanel({ owner, leash, aiEnabled, onResult, payOverride }: {
  owner: PublicKey; leash: LeashState; aiEnabled: boolean;
  onResult: (report: PayReport) => void;
  payOverride?: (recipient: string, amountSol: string) => Promise<PayResult>; // preview mode only
}) {
  const [text, setText] = useState("");
  const [chat, setChat] = useState<ChatItem[]>([]);
  const [intent, setIntent] = useState<PaymentIntent | null>(null); // waiting for "Confirm"
  const [busy, setBusy] = useState<string | null>(null);

  const say = (item: ChatItem) => setChat((c) => [...c, item]);

  // Step 1: send the typed request to the server, which reads it (AI or fallback).
  async function ask(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    const message = text.trim();
    say({ kind: "you", text: message });
    setText("");
    setIntent(null);
    setBusy("Reading your request…");
    try {
      const res = await fetch("/api/agent/understand", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: message }),
      });
      const data = await res.json();
      if (data.error) say({ kind: "agent", text: data.error });
      else setIntent(data as PaymentIntent);
    } catch {
      say({ kind: "agent", text: "I couldn't reach the server." });
    } finally {
      setBusy(null);
    }
  }

  // Step 2: the human confirmed -> the server signs agent_pay; Solana decides.
  async function pay(recipient: string, amountSol: string, label: string) {
    setBusy("Paying. Solana is checking the rules…");
    try {
      let result: PayResult;
      if (payOverride) {
        result = await payOverride(recipient, amountSol);
      } else {
        const res = await fetch("/api/agent/pay", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ owner: owner.toBase58(), recipient, amountSol }),
        });
        result = await res.json();
      }
      say({ kind: "result", label, result });
      onResult({ ...result, label, amountSol, recipient });
    } catch {
      say({ kind: "agent", text: "I couldn't reach the server." });
    } finally {
      setBusy(null);
    }
  }

  function confirmIntent() {
    if (!intent) return;
    const i = intent;
    setIntent(null);
    say({ kind: "agent", text: i.explanation });
    pay(i.recipient, i.amountSol, `Pay ${i.amountSol} SOL to ${shortAddress(i.recipient)}${i.purpose ? ` for ${i.purpose}` : ""}`);
  }

  // --- Test the leash: deliberately break the rules ---
  const perTx = leash.account.perTxLimit;
  const remainingToday = BN.max(new BN(0), leash.account.dailyLimit.sub(effectiveSpent(leash)));
  const firstAllowed = leash.account.allowlist[0]?.toBase58();
  const overAmount = lamportsToSol(perTx.add(solToLamports("0.01")));

  function tryOverspend() {
    // Pay MORE than one payment may be: per-tx limit + 0.01 SOL, to an allowed address.
    const to = firstAllowed ?? Keypair.generate().publicKey.toBase58();
    say({ kind: "you", text: `Test: pay ${overAmount} SOL to ${shortAddress(to)}, over the ${lamportsToSol(perTx)} SOL per-payment limit.` });
    pay(to, overAmount, `Overspend: ${overAmount} SOL`);
  }
  function tryOverDaily() {
    // A payment that fits the per-tx limit but not what is left for today.
    const amount = lamportsToSol(perTx);
    say({ kind: "you", text: `Test: pay ${amount} SOL with only ${lamportsToSol(remainingToday)} SOL left today.` });
    pay(firstAllowed!, amount, `Over today's limit: ${amount} SOL`);
  }
  function tryStranger() {
    // A small payment to a random address that is NOT on the allowlist.
    const stranger = Keypair.generate().publicKey.toBase58();
    say({ kind: "you", text: `Test: pay 0.001 SOL to a stranger, ${shortAddress(stranger)}.` });
    pay(stranger, "0.001", "Pay a stranger 0.001 SOL");
  }

  // Warnings shown BEFORE paying (a preview only: the real check happens on Solana).
  const warnings: string[] = [];
  if (intent) {
    let amount: BN | null = null;
    try { amount = solToLamports(intent.amountSol); } catch { /* shown by the server */ }
    if (leash.account.paused) warnings.push("The agent is paused.");
    if (!leash.account.allowlist.some((a) => a.toBase58() === intent.recipient)) warnings.push("This address isn't on your allowlist.");
    if (amount && amount.gt(perTx)) warnings.push(`It's above the per-payment limit of ${lamportsToSol(perTx)} SOL.`);
    else if (amount && amount.gt(remainingToday)) warnings.push(`Only ${lamportsToSol(remainingToday)} SOL is left for today.`);
    else if (amount && amount.gtn(spendable(leash))) warnings.push("The leash doesn't hold enough SOL.");
  }

  return (
    <div className="space-y-10">
      <Section title="Ask your agent" tour="ask"
        intro={aiEnabled ? "Claude reads your request and explains it. Nothing is paid until you confirm."
          : "A simple reader finds the amount and address (add an Anthropic key to use Claude). Nothing is paid until you confirm."}>
        <div className="space-y-3">
          {chat.length === 0 && (
            <p className="text-sm text-muted">
              Try something like <span className="font-mono text-fg">pay 0.01 SOL to {firstAllowed ? shortAddress(firstAllowed) : "<address>"} for hosting</span>
              {firstAllowed && (
                <>
                  {" "}
                  <button className="text-green underline underline-offset-2"
                    onClick={() => setText(`pay 0.01 SOL to ${firstAllowed} for hosting`)}>Use this example</button>
                </>
              )}
            </p>
          )}
          {chat.map((item, i) => <ChatLine key={i} item={item} />)}
        </div>

        {intent && (
          <div className="mt-4 rounded-lg border border-green/50 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-medium text-fg">Confirm this payment?</p>
              <span className="text-xs text-muted">{intent.source === "ai" ? "Read by Claude" : "Read by the simple reader"}</span>
            </div>
            <p className="mt-2 text-sm text-fg">{intent.explanation}</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted">Amount</dt><dd className="tabular font-mono">{intent.amountSol} SOL</dd>
              <dt className="text-muted">To</dt><dd className="break-all font-mono text-xs leading-5">{intent.recipient}</dd>
              {intent.purpose && (<><dt className="text-muted">For</dt><dd>{intent.purpose}</dd></>)}
            </dl>
            {intent.note && <p className="mt-2 text-xs text-muted">{intent.note}</p>}
            {warnings.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm text-green">
                {warnings.map((w) => <li key={w}>{w} Leash will probably block this.</li>)}
              </ul>
            )}
            <div className="mt-4 flex flex-wrap gap-3">
              <Button onClick={confirmIntent} disabled={busy !== null}>Confirm and pay</Button>
              <Button variant="quiet" onClick={() => setIntent(null)} disabled={busy !== null}>Cancel</Button>
            </div>
          </div>
        )}

        <form onSubmit={ask} className="mt-4 flex gap-2">
          <label htmlFor="agent-request" className="sr-only">Your request to the agent</label>
          <input id="agent-request" value={text} onChange={(e) => setText(e.target.value)} placeholder="pay 0.05 SOL to <address> for hosting"
            className="h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 text-sm text-fg placeholder:text-muted/60 focus:border-green focus:outline-none" />
          <Button type="submit" disabled={busy !== null || !text.trim()} className="h-11">Ask</Button>
        </form>
        {busy && <p className="mt-2 text-sm text-muted" role="status">{busy}</p>}
      </Section>

      <Section title="Test the leash" tour="test" intro="Make the agent try to break a rule. Solana refuses, and the leash shows you why.">
        <div className="flex flex-wrap gap-3">
          <Button variant="danger" onClick={tryOverspend} disabled={busy !== null}>Try to overspend</Button>
          <Button variant="quiet" onClick={tryStranger} disabled={busy !== null}>Pay a stranger</Button>
          <Button variant="quiet" onClick={tryOverDaily} disabled={busy !== null || !firstAllowed || remainingToday.gte(perTx)}>
            Go over today&apos;s limit
          </Button>
        </div>
        <ul className="mt-3 space-y-1 text-sm text-muted">
          <li><span className="text-fg">Try to overspend</span> sends {overAmount} SOL, just over the {lamportsToSol(perTx)} SOL per-payment limit.</li>
          <li><span className="text-fg">Pay a stranger</span> sends 0.001 SOL to an address that isn&apos;t on your allowlist.</li>
          <li>
            <span className="text-fg">Go over today&apos;s limit</span>{" "}
            {firstAllowed && remainingToday.gte(perTx)
              ? `unlocks when less than ${lamportsToSol(perTx)} SOL is left today (${lamportsToSol(remainingToday)} SOL now).`
              : "sends a full-size payment when there isn't enough left today."}
          </li>
          <li>To see <span className="text-fg">Paused</span>, pause the agent above the leash, then try any payment.</li>
        </ul>
      </Section>
    </div>
  );
}

// One line in the chat (plain, no bubbles).
function ChatLine({ item }: { item: ChatItem }) {
  if (item.kind === "you") {
    return <p className="text-sm text-fg"><span className="text-muted">You: </span>{item.text}</p>;
  }
  if (item.kind === "agent") {
    return <p className="text-sm text-fg"><span className="text-muted">Agent: </span>{item.text}</p>;
  }
  const { result } = item;
  const tone = result.ok ? "text-green" : "text-danger";
  const word = result.ok ? "Paid" : result.blocked ? `Blocked by Leash (${result.blocked.name})` : `Failed: ${result.error}`;
  return (
    <p className="text-sm">
      <span className={`font-medium ${tone}`}>{word}</span>
      <span className="text-muted"> · {item.label}</span>
      {result.signature && <> · <TxLink signature={result.signature} /></>}
    </p>
  );
}
