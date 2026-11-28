"use client";
import { useState, type ReactNode } from "react";
import type { LogEntry } from "@/lib/activity";
import { formatWhen } from "@/lib/time";
import { Section, TxLink } from "./ui";

export type { LogEntry };

type Filter = "all" | "payment" | "blocked" | "owner";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "payment", label: "Payments" },
  { id: "blocked", label: "Blocked" },
  { id: "owner", label: "Your actions" },
];

const RESULT = {
  ok: { text: "done", className: "text-green", dot: "bg-green" },
  blocked: { text: "blocked", className: "text-danger", dot: "bg-danger" },
  failed: { text: "failed", className: "text-[#ffb547]", dot: "bg-[#ffb547]" },
};

export default function ActivityLog({ entries, title = "Activity", status, action, markUnsaved = false }: {
  entries: LogEntry[];
  markUnsaved?: boolean; // tag entries that exist only in this browser session
  title?: string;
  status?: ReactNode;   // where the history comes from (saved or this session only)
  action?: ReactNode;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const now = new Date();
  const shown = entries.filter((e) =>
    filter === "all" ? true : filter === "blocked" ? e.result === "blocked" : e.group === filter);
  const count = (f: Filter) => entries.filter((e) => (f === "blocked" ? e.result === "blocked" : f === "all" || e.group === f)).length;

  return (
    <Section title={title} action={action}
      intro={<>Every transaction links to the devnet explorer.{status && <> {status}</>}</>}>
      {entries.length > 0 && (
        <div role="tablist" aria-label="Filter activity" className="mb-3 flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button key={f.id} role="tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)}
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${filter === f.id ? "border-fg text-fg" : "border-line text-muted hover:text-fg"}`}>
              {f.label} <span className="tabular text-muted">{count(f.id)}</span>
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 ? (
        <p className="text-sm text-muted">
          {entries.length === 0 ? "Payments, blocks and rule changes will show up here." : "Nothing in this filter yet."}
        </p>
      ) : (
        <ul className="divide-y divide-line/70">
          {shown.map((e) => {
            const r = RESULT[e.result];
            return (
              <li key={e.id} className="grid grid-cols-[auto_1fr] gap-x-3 py-3 text-sm sm:grid-cols-[auto_1fr_auto] sm:items-baseline">
                <span className={`mt-1.5 h-2 w-2 rounded-full sm:mt-0 ${r.dot}`} aria-hidden="true" />
                <div className="min-w-0">
                  <span className="text-fg">{e.label}</span>{" "}
                  <span className={r.className}>{r.text}</span>
                  {e.detail && <p className="mt-0.5 break-words text-xs text-muted">{e.detail}</p>}
                  <p className="tabular mt-0.5 font-mono text-xs text-muted">
                    <time dateTime={new Date(e.at).toISOString()}>{formatWhen(new Date(e.at), now)}</time>
                    {markUnsaved && !e.saved && <span title="Shown from this browser session; not saved yet."> · this session</span>}
                  </p>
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
