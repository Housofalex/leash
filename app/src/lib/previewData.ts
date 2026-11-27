// Sample data for preview mode (development only, see preview.ts). No chain access.
import { Keypair, type PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import type { LeashState } from "@/components/LeashStatus";
import { findLeashAddress, solToLamports, type LeashErrorInfo } from "./leash";
import { parseWithoutAI } from "./parseRequest";

export type PreviewPayResult = { ok: boolean; signature?: string; blocked?: LeashErrorInfo | null; error?: string };

// Unique to this module; the build check searches for it to prove the module
// is absent from the production build.
export const PREVIEW_MARKER = "leash-preview-sample-data-v1";

export type PreviewData = {
  marker: string;
  kind: "1" | "empty";
  owner: PublicKey;
  agentInfo: { address: string; balance: number; aiEnabled: boolean };
  leash: LeashState | null;
  // Simulates agent_pay's rules locally.
  pay: (recipient: string, amountSol: string) => Promise<PreviewPayResult>;
  understand: (text: string) => Promise<unknown>;
};

const demoKey = (n: number) => Keypair.fromSeed(new Uint8Array(32).fill(n)).publicKey;

export function makePreview(kind: "1" | "empty"): PreviewData {
  const owner = demoKey(1);
  const agent = demoKey(2);
  const now = Math.floor(Date.now() / 1000);
  const state: LeashState = {
    address: findLeashAddress(owner, agent),
    account: {
      owner, agent,
      dailyLimit: solToLamports("0.1"),
      perTxLimit: solToLamports("0.04"),
      spentToday: solToLamports("0.06"),
      windowStart: new BN(now - 5 * 3600),
      paused: false,
      allowlist: [demoKey(3), demoKey(4)],
      bump: 255,
    },
    balance: 420_000_000 + 1_670_000,
    rentMin: 1_670_000,
    now,
  };
  const err = (code: number, name: string, msg: string) => ({ ok: false, blocked: { code, name, msg }, error: msg });

  return {
    marker: PREVIEW_MARKER,
    kind,
    owner,
    agentInfo: { address: agent.toBase58(), balance: 99_950_000, aiEnabled: false },
    leash: kind === "empty" ? null : state,
    understand: async (text) => parseWithoutAI(text),
    pay: async (recipient, amountSol) => {
      await new Promise((r) => setTimeout(r, 700));
      const a = state.account;
      const amount = solToLamports(amountSol);
      if (a.paused) return err(6000, "Paused", "The leash is paused");
      if (!a.allowlist.some((k) => k.toBase58() === recipient)) return err(6001, "RecipientNotAllowed", "The recipient is not in the allowlist");
      if (amount.gt(a.perTxLimit)) return err(6002, "OverTxLimit", "The amount is above the per-transaction limit");
      if (a.spentToday.add(amount).gt(a.dailyLimit)) return err(6003, "OverDailyLimit", "This payment would go over the daily limit");
      a.spentToday = a.spentToday.add(amount);
      state.balance -= Number(amount.toString());
      return { ok: true };
    },
  };
}
