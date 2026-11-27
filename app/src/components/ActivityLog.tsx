"use client";
import { Section, TxLink } from "./ui";

export type LogEntry = {
  id: number;
  label: string;        // e.g. "Deposit 0.5 SOL"
  ok: boolean;
  detail?: string;      // error text or extra info
  signature?: string;
  time: string;
  agent?: string;       // agent address the entry belongs to
  agentName?: string;
  agentColor?: string;
};

export default function ActivityLog({ entries, title = "Activity" }: { entries: LogEntry[]; title?: string }) {
  return (
    <Section title={title} intro="Every transaction links to the devnet explorer.">
      {entries.length === 0 ? (
        <p className="text-sm text-muted">Payments, blocks and rule changes will show up here.</p>
      ) : (
        <ul className="divide-y divide-line/70">
          {entries.map((e) => {
            const blocked = !e.ok && e.detail?.startsWith("Blocked by Leash");
            return (
              <li key={e.id} className="grid grid-cols-[4.5rem_1fr] gap-x-3 py-3 text-sm sm:grid-cols-[5.5rem_1fr_auto] sm:items-baseline">
                <span className="tabular font-mono text-xs text-muted">{e.time}</span>
                <div className="min-w-0">
                  {e.agentName && (
                    <span className="mr-2 inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-xs text-fg">
                      <span className="h-2 w-2 rounded-full" style={{ background: e.agentColor }} />{e.agentName}
                    </span>
                  )}
                  <span className="text-fg">{e.label}</span>{" "}
                  <span className={e.ok ? "text-green" : "text-danger"}>
                    {e.ok ? "done" : blocked ? "blocked" : "failed"}
                  </span>
                  {e.detail && <p className="mt-0.5 break-words text-xs text-muted">{e.detail}</p>}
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
