"use client";
// Agent side: free-text payment requests with a confirm step, plus "Test the leash"
// actions that deliberately break each rule. Results are reported to the dashboard.
import { Keypair, type PublicKey } from "@solana/web3.js";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { friendlyError, lamportsToSol, shortAddress, solToLamports, type LeashErrorInfo } from "@/lib/leash";
import type { PaymentIntent } from "@/lib/parseRequest";
import { blockSentence } from "./LeashStage";
import { paymentWarnings, remaining24h, type LeashState } from "./LeashStatus";
import { Button, Section, TxLink } from "./ui";
import { useOwnerSession } from "./useOwnerSession";

export type PayResult = { ok: boolean; signature?: string; blocked?: LeashErrorInfo | null; error?: string };
export type PayReport = PayResult & { label: string; amountSol: string; recipient: string };

type ChatItem =
  | { kind: "you"; text: string }
  | { kind: "agent"; text: string }
  | { kind: "result"; label: string; result: PayResult };

const MUTE_KEY = "leash-voice-muted";
const MAX_RECORDING_MS = 60_000;

function readMuted(): boolean {
  try { return window.localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; }
}

export default function AgentPanel({ agent, leash, aiEnabled, voiceEnabled = false, invoiceEnabled = false, onResult, payOverride, understandOverride }: {
  agent: PublicKey; leash: LeashState; aiEnabled: boolean; voiceEnabled?: boolean; invoiceEnabled?: boolean;
  onResult: (report: PayReport) => void;
  payOverride?: (recipient: string, amountSol: string) => Promise<PayResult>; // preview mode only
  understandOverride?: (text: string) => Promise<unknown>; // preview mode only
}) {
  const { authFetch } = useOwnerSession();
  const [text, setText] = useState("");
  const [chat, setChat] = useState<ChatItem[]>([]);
  const [intent, setIntent] = useState<PaymentIntent | null>(null); // awaiting confirmation
  const [busy, setBusy] = useState<string | null>(null);

  const [invoiceUrl, setInvoiceUrl] = useState("");
  const [recording, setRecording] = useState(false);
  const [muted, setMuted] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setMuted(readMuted()), 0);
    return () => {
      clearTimeout(t);
      recorder.current?.stream.getTracks().forEach((track) => track.stop());
      audio.current?.pause();
    };
  }, []);

  const say = (item: ChatItem) => setChat((c) => [...c, item]);

  // The agent's voice: short answers read aloud by ElevenLabs (server-side), unless muted.
  async function speakOut(line: string) {
    if (!voiceEnabled || muted || payOverride) return;
    try {
      const res = await authFetch("/api/voice/speak", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: line.slice(0, 400) }),
      });
      if (!res.ok) return;
      const url = URL.createObjectURL(await res.blob());
      audio.current?.pause();
      const player = new Audio(url);
      audio.current = player;
      player.onended = () => URL.revokeObjectURL(url);
      await player.play().catch(() => URL.revokeObjectURL(url));
    } catch {
      /* voice is optional; the text is already on screen */
    }
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    if (next) audio.current?.pause();
    try { window.localStorage.setItem(MUTE_KEY, next ? "1" : "0"); } catch { /* storage unavailable */ }
  }

  // Microphone: starts only on click, stops on the second click or after a minute.
  async function toggleRecording() {
    if (recording) {
      recorder.current?.stop();
      return;
    }
    if (busy) return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      say({ kind: "agent", text: "I can't use the microphone. Allow it in your browser, or type your request." });
      return;
    }
    const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const timer = setTimeout(() => { if (rec.state === "recording") rec.stop(); }, MAX_RECORDING_MS);
    rec.onstop = async () => {
      clearTimeout(timer);
      stream.getTracks().forEach((track) => track.stop());
      recorder.current = null;
      setRecording(false);
      const blob = new Blob(chunks, { type: (rec.mimeType || type || "audio/webm").split(";")[0] });
      setBusy("Listening to your request…");
      try {
        const res = await authFetch("/api/voice/transcribe", { method: "POST", headers: { "content-type": blob.type }, body: blob });
        const data = await res.json();
        setBusy(null);
        if (!res.ok) {
          say({ kind: "agent", text: data.error ?? "Voice recognition failed." });
          return;
        }
        await askText(data.text as string);
      } catch (err) {
        setBusy(null);
        say({ kind: "agent", text: friendlyError(err) });
      }
    };
    recorder.current = rec;
    rec.start();
    setRecording(true);
  }

  async function ask(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    await askText(text.trim());
  }

  async function askText(message: string) {
    say({ kind: "you", text: message });
    setText("");
    setIntent(null);
    setBusy("Reading your request…");
    try {
      const data = understandOverride
        ? ((await understandOverride(message)) as Record<string, unknown>)
        : await (await authFetch("/api/agent/understand", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: message }),
        })).json();
      if (data.error) {
        say({ kind: "agent", text: data.error });
        speakOut(data.error);
      } else {
        setIntent(data as PaymentIntent);
        speakOut(`${(data as PaymentIntent).explanation} Confirm to pay.`);
      }
    } catch (err) {
      say({ kind: "agent", text: friendlyError(err) });
    } finally {
      setBusy(null);
    }
  }

  async function pay(recipient: string, amountSol: string, label: string) {
    setBusy("Paying. Solana is checking the rules…");
    try {
      let result: PayResult;
      if (payOverride) {
        result = await payOverride(recipient, amountSol);
      } else {
        const res = await authFetch("/api/agent/pay", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ agent: agent.toBase58(), recipient, amountSol }),
        });
        result = await res.json();
      }
      say({ kind: "result", label, result });
      onResult({ ...result, label, amountSol, recipient });
      speakOut(result.ok ? `Paid ${amountSol} SOL.`
        : result.blocked ? `Blocked by Leash. ${blockSentence(result.blocked.name, {
          amount: amountSol, perTx: lamportsToSol(leash.account.perTxLimit), remaining: lamportsToSol(remaining24h(leash)),
        })}`
        : "The payment failed.");
    } catch (err) {
      say({ kind: "agent", text: friendlyError(err) });
    } finally {
      setBusy(null);
    }
  }

  async function readInvoice(e: FormEvent) {
    e.preventDefault();
    const link = invoiceUrl.trim();
    if (!link || busy) return;
    say({ kind: "you", text: `Pay the invoice at ${link}` });
    setIntent(null);
    setBusy("Reading the invoice…");
    try {
      const res = await authFetch("/api/agent/invoice", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: link }),
      });
      const data = await res.json();
      if (data.error) {
        say({ kind: "agent", text: data.error });
        speakOut(data.error);
      } else {
        setInvoiceUrl("");
        setIntent(data as PaymentIntent);
        speakOut(`${(data as PaymentIntent).explanation}`);
      }
    } catch (err) {
      say({ kind: "agent", text: friendlyError(err) });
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

  // --- Rule tests: each attempt is expected to be rejected on-chain ---
  const perTx = leash.account.perTxLimit;
  const remaining24hLeft = remaining24h(leash);
  const firstAllowed = leash.account.allowlist[0]?.toBase58();
  const overAmount = lamportsToSol(perTx.add(solToLamports("0.01")));

  function tryOverspend() {
    // Per-tx limit + 0.01 SOL to an allowlisted address.
    const to = firstAllowed ?? Keypair.generate().publicKey.toBase58();
    say({ kind: "you", text: `Test: pay ${overAmount} SOL to ${shortAddress(to)}, over the ${lamportsToSol(perTx)} SOL per-payment limit.` });
    pay(to, overAmount, `Overspend: ${overAmount} SOL`);
  }
  function tryOverDaily() {
    // Within the per-tx limit but above what is left in the rolling 24-hour window.
    const amount = lamportsToSol(perTx);
    say({ kind: "you", text: `Test: pay ${amount} SOL with only ${lamportsToSol(remaining24hLeft)} SOL left in the last 24 hours.` });
    pay(firstAllowed!, amount, `Over the 24-hour limit: ${amount} SOL`);
  }
  function tryStranger() {
    // Small payment to a random address not on the allowlist.
    const stranger = Keypair.generate().publicKey.toBase58();
    say({ kind: "you", text: `Test: pay 0.001 SOL to a stranger, ${shortAddress(stranger)}.` });
    pay(stranger, "0.001", "Pay a stranger 0.001 SOL");
  }

  const warnings = intent ? paymentWarnings(leash, intent.amountSol, intent.recipient) : [];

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
              <span className="text-xs text-muted">
                {intent.source === "ai" ? "Read by Claude" : intent.source === "invoice" ? "Read from the invoice by Firecrawl" : "Read by the simple reader"}
              </span>
            </div>
            <p className="mt-2 text-sm text-fg">{intent.explanation}</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted">Amount</dt><dd className="tabular font-mono">{intent.amountSol} SOL</dd>
              <dt className="text-muted">To</dt><dd className="break-all font-mono text-xs leading-5">{intent.recipient}</dd>
              {intent.purpose && (<><dt className="text-muted">For</dt><dd>{intent.purpose}</dd></>)}
            </dl>
            {intent.invoiceUrl && (
              <p className="mt-2 break-all text-xs text-muted">
                Invoice: <a href={intent.invoiceUrl} target="_blank" rel="noreferrer noopener" className="text-green underline underline-offset-2">{intent.invoiceUrl}</a>
              </p>
            )}
            {intent.note && <p className="mt-2 text-xs text-muted">{intent.note}</p>}
            {(intent.warnings ?? []).length > 0 && (
              <ul className="mt-3 space-y-1 text-sm text-[#ffb547]">
                {intent.warnings!.map((w) => <li key={w}>{w}</li>)}
              </ul>
            )}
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
          {voiceEnabled && !payOverride && (
            <Button type="button" variant={recording ? "danger" : "quiet"} onClick={toggleRecording}
              disabled={busy !== null && !recording} aria-pressed={recording} className="h-11"
              aria-label={recording ? "Stop recording and send" : "Speak your request"}>
              {recording ? "Stop" : "Speak"}
            </Button>
          )}
          <Button type="submit" disabled={busy !== null || !text.trim()} className="h-11">Ask</Button>
        </form>
        {recording && <p className="mt-2 text-sm text-danger" role="status">Recording… click Stop when you are done.</p>}
        {voiceEnabled && !payOverride && (
          <button type="button" onClick={toggleMute} aria-pressed={muted}
            className="mt-2 text-xs text-muted underline underline-offset-2 hover:text-fg">
            {muted ? "Voice answers off: turn on" : "Voice answers on: mute"}
          </button>
        )}

        {invoiceEnabled && !payOverride && (
          <form onSubmit={readInvoice} className="mt-6 border-t border-line pt-4">
            <label htmlFor="invoice-url" className="text-sm font-medium text-fg">Pay an invoice</label>
            <p className="mt-0.5 text-xs text-muted">Paste a link to an invoice page. The agent reads it and proposes the payment; you confirm.</p>
            <div className="mt-2 flex gap-2">
              <input id="invoice-url" type="url" inputMode="url" value={invoiceUrl} onChange={(e) => setInvoiceUrl(e.target.value)}
                placeholder="https://…/invoice" maxLength={2048}
                className="h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 text-sm text-fg placeholder:text-muted/60 focus:border-green focus:outline-none" />
              <Button type="submit" variant="quiet" disabled={busy !== null || !invoiceUrl.trim()} className="h-11">Read invoice</Button>
            </div>
          </form>
        )}
        {busy && <p className="mt-2 text-sm text-muted" role="status">{busy}</p>}
      </Section>

      <Section title="Test the leash" tour="test" intro="Make the agent try to break a rule. Solana refuses, and the leash shows you why.">
        <div className="flex flex-wrap gap-3">
          <Button variant="danger" onClick={tryOverspend} disabled={busy !== null}>Try to overspend</Button>
          <Button variant="quiet" onClick={tryStranger} disabled={busy !== null}>Pay a stranger</Button>
          <Button variant="quiet" onClick={tryOverDaily} disabled={busy !== null || !firstAllowed || remaining24hLeft.gte(perTx)}>
            Go over the 24-hour limit
          </Button>
        </div>
        <ul className="mt-3 space-y-1 text-sm text-muted">
          <li><span className="text-fg">Try to overspend</span> sends {overAmount} SOL, just over the {lamportsToSol(perTx)} SOL per-payment limit.</li>
          <li><span className="text-fg">Pay a stranger</span> sends 0.001 SOL to an address that isn&apos;t on your allowlist.</li>
          <li>
            <span className="text-fg">Go over the 24-hour limit</span>{" "}
            {firstAllowed && remaining24hLeft.gte(perTx)
              ? `unlocks when less than ${lamportsToSol(perTx)} SOL is left in the last 24 hours (${lamportsToSol(remaining24hLeft)} SOL now).`
              : "sends a full-size payment when there isn't enough left in the last 24 hours."}
          </li>
          <li>To see <span className="text-fg">Paused</span>, pause the agent above the leash, then try any payment.</li>
        </ul>
      </Section>
    </div>
  );
}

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
