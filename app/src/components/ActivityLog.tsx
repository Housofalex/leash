"use client";
// Everything that happened, newest first. A plain list: time, what, result, explorer link.
import { Section, TxLink } from "./ui";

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
    <Section title="Activity" intro="Every transaction links to the devnet explorer.">
      {entries.length === 0 ? (
        <p className="text-sm text-stone">Payments, blocks and rule changes will show up here.</p>
      ) : (
        <ul className="divide-y divide-line/70">
          {entries.map((e) => {
            const blocked = !e.ok && e.detail?.startsWith("Blocked by Leash");
            return (
              <li key={e.id} className="grid grid-cols-[4.5rem_1fr] gap-x-3 py-3 text-sm sm:grid-cols-[5.5rem_1fr_auto] sm:items-baseline">
                <span className="tabular font-mono text-xs text-stone">{e.time}</span>
                <div className="min-w-0">
                  <span className="text-bone">{e.label}</span>{" "}
                  <span className={e.ok ? "text-brass" : "text-signal"}>
                    {e.ok ? "done" : blocked ? "blocked" : "failed"}
                  </span>
                  {e.detail && <p className="mt-0.5 break-words text-xs text-stone">{e.detail}</p>}
                </div>
                {e.signature && <div className="col-start-2 mt-1 sm:col-start-3 sm:mt-0"><TxLink signature={e.signature} label="Explorer" /></div>}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
