"use client";
// A list of everything that happened, newest first, each with its explorer link.
import { Card, TxLink } from "./ui";

export type LogEntry = {
  id: number;
  label: string;        // what we tried to do, e.g. "Deposit 0.5 SOL"
  ok: boolean;          // did it work?
  detail?: string;      // error text or extra info
  signature?: string;   // transaction id (for the explorer link)
  time: string;
};

export default function ActivityLog({ entries }: { entries: LogEntry[] }) {
  return (
    <Card title="Activity" subtitle="Every transaction links to the devnet explorer.">
      {entries.length === 0 ? (
        <p className="text-sm text-zinc-500">Nothing yet.</p>
      ) : (
        <ul className="space-y-2">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-col gap-1 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <span className={e.ok ? "text-emerald-400" : "text-rose-400"}>{e.ok ? "✓" : "✕"}</span>{" "}
                <span className="font-medium">{e.label}</span>
                {e.detail && <p className="mt-0.5 break-words text-xs text-zinc-400">{e.detail}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-3 text-xs text-zinc-500">
                <span>{e.time}</span>
                {e.signature && <TxLink signature={e.signature} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
