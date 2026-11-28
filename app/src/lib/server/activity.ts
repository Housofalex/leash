import "server-only";
import { BorshInstructionCoder } from "@anchor-lang/core";
import { PublicKey, SystemInstruction, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import BN from "bn.js";
import { serverConnection } from "@/lib/agent.server";
import type { ActivityKind, SavedActivity } from "@/lib/activity";
import { findLeashAddress, IDL, PROGRAM_ID } from "@/lib/leash";
import { db, dbEnabled, q } from "./supabase";

export type { ActivityKind };
export type ActivityResult = SavedActivity["result"];

export type ActivityInput = {
  owner: string;
  agent?: string | null;
  kind: ActivityKind;
  result: ActivityResult;
  amountLamports?: string | null;
  recipient?: string | null;
  reason?: string | null;
  signature?: string | null;
};

export type ActivityRow = SavedActivity;

const MAX_LIST = 100;

/** Stores one activity entry. Never throws: logging must not break a payment. */
export async function logActivity(entry: ActivityInput): Promise<boolean> {
  if (!dbEnabled()) return false;
  try {
    await db("activity?on_conflict=signature", {
      method: "POST",
      prefer: "return=minimal,resolution=ignore-duplicates",
      body: {
        owner: entry.owner,
        agent: entry.agent ?? null,
        kind: entry.kind,
        result: entry.result,
        amount_lamports: entry.amountLamports ?? null,
        recipient: entry.recipient ?? null,
        reason: entry.reason ? entry.reason.slice(0, 200) : null,
        signature: entry.signature ?? null,
      },
    });
    return true;
  } catch (err) {
    console.error("activity log failed", err instanceof Error ? err.message : err);
    return false;
  }
}

/** The newest entries of one owner, optionally for one agent. */
export async function listActivity(owner: string, agent: string | null, limit = 50): Promise<ActivityRow[]> {
  const n = Math.min(Math.max(1, limit), MAX_LIST);
  const filter = `owner=eq.${q(owner)}${agent ? `&agent=eq.${q(agent)}` : ""}`;
  const rows = await db<{
    id: number; created_at: string; agent: string | null; kind: ActivityKind; result: ActivityResult;
    amount_lamports: number | string | null; recipient: string | null; reason: string | null; signature: string | null;
  }[]>(`activity?select=id,created_at,agent,kind,result,amount_lamports,recipient,reason,signature&${filter}&order=created_at.desc,id.desc&limit=${n}`);
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    agent: r.agent,
    kind: r.kind,
    result: r.result,
    amountLamports: r.amount_lamports === null ? null : String(r.amount_lamports),
    recipient: r.recipient,
    reason: r.reason,
    signature: r.signature,
  }));
}

// ---------------------------------------------------------------------------------------
// Owner transactions are signed in the browser. The browser only reports the signature;
// the server reads the transaction from the chain and derives what happened, so an entry
// can only describe a real transaction that this owner signed for this agent's leash.
// ---------------------------------------------------------------------------------------

const coder = new BorshInstructionCoder(IDL);
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const arg = (data: Record<string, unknown>, name: string) => data[name] ?? data[camel(name)];

/** Derives activity entries from a leash instruction or a fee top-up in a transaction. */
export function describeOwnerInstruction(
  ix: TransactionInstruction, owner: PublicKey, agent: PublicKey,
): Omit<ActivityInput, "owner" | "result" | "signature"> | null {
  const leash = findLeashAddress(owner, agent);

  if (ix.programId.equals(SystemProgram.programId)) {
    try {
      if (SystemInstruction.decodeInstructionType(ix) !== "Transfer") return null;
      const t = SystemInstruction.decodeTransfer(ix);
      if (!t.fromPubkey.equals(owner) || !t.toPubkey.equals(agent)) return null;
      return { agent: agent.toBase58(), kind: "fee_topup", amountLamports: t.lamports.toString() };
    } catch {
      return null;
    }
  }
  if (!ix.programId.equals(PROGRAM_ID)) return null;

  const decoded = coder.decode(Buffer.from(ix.data));
  if (!decoded) return null;
  const name = camel(decoded.name);
  const data = decoded.data as Record<string, unknown>;
  // Every owner instruction lists the owner first and the leash second.
  if (ix.keys.length < 2 || !ix.keys[0].pubkey.equals(owner) || !ix.keys[1].pubkey.equals(leash)) return null;
  const amount = (v: unknown) => (BN.isBN(v) ? (v as BN).toString() : null);
  const a = agent.toBase58();

  switch (name) {
    case "createLeash": return { agent: a, kind: "leash_created" };
    case "deposit": return { agent: a, kind: "deposit", amountLamports: amount(arg(data, "amount")) };
    case "withdraw": return { agent: a, kind: "withdraw", amountLamports: amount(arg(data, "amount")) };
    case "setPaused": return { agent: a, kind: arg(data, "paused") ? "pause" : "unpause" };
    case "updateRules": return { agent: a, kind: "rules" };
    case "closeLeash": return { agent: a, kind: "leash_closed" };
    case "upgradeLeash": return { agent: a, kind: "leash_upgraded" };
    default: return null;
  }
}

/**
 * Reads a confirmed transaction and logs the owner action it contains. Returns false when
 * the transaction is unknown, not signed by `owner`, or does not touch `agent`'s leash.
 */
export async function recordOwnerTransaction(owner: PublicKey, agent: PublicKey, signature: string): Promise<boolean> {
  let tx = null;
  for (let attempt = 0; attempt < 5 && !tx; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1000));
    tx = await serverConnection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  }
  if (!tx) return false;

  const message = tx.transaction.message;
  const keys = message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses });
  const ownerIndex = keys.staticAccountKeys.findIndex((k) => k.equals(owner));
  if (ownerIndex < 0 || !message.isAccountSigner(ownerIndex)) return false;

  for (const c of message.compiledInstructions) {
    const ix: TransactionInstruction = {
      programId: keys.get(c.programIdIndex)!,
      keys: c.accountKeyIndexes.map((i) => ({ pubkey: keys.get(i)!, isSigner: message.isAccountSigner(i), isWritable: message.isAccountWritable(i) })),
      data: Buffer.from(c.data),
    } as TransactionInstruction;
    const found = describeOwnerInstruction(ix, owner, agent);
    if (found) {
      return logActivity({
        ...found,
        owner: owner.toBase58(),
        result: tx.meta?.err ? "failed" : "ok",
        reason: tx.meta?.err ? "The transaction failed on-chain." : null,
        signature,
      });
    }
  }
  return false;
}
