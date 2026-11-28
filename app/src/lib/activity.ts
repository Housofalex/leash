// Activity entries as shown in the dashboard: saved ones from /api/activity and the ones
// created in this browser session, merged into one list.
import { LEASH_ERRORS, lamportsToSol, shortAddress } from "./leash";

export type ActivityKind =
  | "payment" | "deposit" | "withdraw" | "pause" | "unpause" | "rules"
  | "leash_created" | "leash_closed" | "leash_upgraded" | "agent_created" | "fee_topup";

/** A row from GET /api/activity. */
export type SavedActivity = {
  id: number;
  createdAt: string;
  agent: string | null;
  kind: ActivityKind;
  result: "ok" | "blocked" | "failed";
  amountLamports: string | null;
  recipient: string | null;
  reason: string | null;
  signature: string | null;
};

export type LogEntry = {
  id: string;
  at: number;           // ms since epoch
  label: string;        // e.g. "Deposit 0.5 SOL"
  result: "ok" | "blocked" | "failed";
  group: "payment" | "owner";
  detail?: string;
  signature?: string;
  agent?: string;
  saved?: boolean;      // stored in the database (visible on every device)
};

const sol = (lamports: string | null) => (lamports === null ? "" : ` ${lamportsToSol(BigInt(lamports))} SOL`);

/** Plain-English text for an on-chain rule error name, e.g. "OverTxLimit". */
export function reasonText(reason: string | null | undefined): string | undefined {
  if (!reason) return undefined;
  const known = LEASH_ERRORS.find((e) => e.name === reason);
  return known ? `Blocked by Leash: ${known.msg}` : reason;
}

export function labelFor(a: Pick<SavedActivity, "kind" | "amountLamports" | "recipient">): string {
  switch (a.kind) {
    case "payment": return `Payment${sol(a.amountLamports)}${a.recipient ? ` to ${shortAddress(a.recipient)}` : ""}`;
    case "deposit": return `Deposit${sol(a.amountLamports)}`;
    case "withdraw": return `Withdraw${sol(a.amountLamports)}`;
    case "pause": return "Paused";
    case "unpause": return "Unpaused";
    case "rules": return "Rules changed";
    case "leash_created": return "Leash created";
    case "leash_closed": return "Leash closed";
    case "leash_upgraded": return "Leash upgraded";
    case "agent_created": return "Agent created";
    case "fee_topup": return `Fee top-up${sol(a.amountLamports)}`;
  }
}

export function fromSaved(a: SavedActivity): LogEntry {
  return {
    id: `saved-${a.id}`,
    at: Date.parse(a.createdAt),
    label: labelFor(a),
    result: a.result,
    group: a.kind === "payment" ? "payment" : "owner",
    detail: a.result === "blocked" ? reasonText(a.reason) : a.result === "failed" ? a.reason ?? undefined : undefined,
    signature: a.signature ?? undefined,
    agent: a.agent ?? undefined,
    saved: true,
  };
}

/** Saved entries plus local ones that are not saved yet (matched by signature), newest first. */
export function mergeActivity(saved: LogEntry[], local: LogEntry[]): LogEntry[] {
  const known = new Set(saved.map((e) => e.signature).filter(Boolean));
  const pending = local.filter((e) => !e.signature || !known.has(e.signature));
  return [...saved, ...pending].sort((a, b) => b.at - a.at);
}
