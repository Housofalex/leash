// Sample data for preview mode (development only, see preview.ts). No chain access.
import { Keypair, type PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { HOUR_SECONDS, spentLast24h, WINDOW_HOURS, type LeashState } from "@/components/LeashStatus";
import type { AgentEntry } from "./agentRegistry";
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
  aiEnabled: boolean;
  serverAgents: { address: string; balance: number; kind: "default" | "managed" }[];
  registry: AgentEntry[];
  leashes: LeashState[];
  // Simulates agent_pay's rules locally.
  pay: (agent: string, recipient: string, amountSol: string) => Promise<PreviewPayResult>;
  understand: (text: string) => Promise<unknown>;
};

const demoKey = (n: number) => Keypair.fromSeed(new Uint8Array(32).fill(n)).publicKey;
const RENT = 1_670_000;

export function makePreview(kind: "1" | "empty"): PreviewData {
  const owner = demoKey(1);
  const now = Math.floor(Date.now() / 1000);
  const shop = demoKey(3);
  const hour = Math.floor(now / HOUR_SECONDS);
  // Rolling-limit slots with `spent` recorded five hours ago.
  const slots = (spent: string) => Array.from({ length: WINDOW_HOURS }, (_, i) =>
    (i === (hour - 5) % WINDOW_HOURS ? solToLamports(spent) : new BN(0)));

  const mk = (agent: PublicKey, o: { daily: string; perTx: string; spent: string; balance: number; paused?: boolean }): LeashState => ({
    address: findLeashAddress(owner, agent),
    account: {
      owner, agent,
      dailyLimit: solToLamports(o.daily),
      perTxLimit: solToLamports(o.perTx),
      spentToday: solToLamports(o.spent),
      windowStart: new BN(now - 5 * 3600),
      hourlySpent: slots(o.spent),
      lastHour: new BN(hour),
      paused: o.paused ?? false,
      allowlist: [shop, demoKey(4)],
      bump: 255,
    },
    balance: o.balance + RENT,
    rentMin: RENT,
    now,
  });

  const research = demoKey(2), trading = demoKey(5), hosting = demoKey(6);
  const leashes = kind === "empty" ? [] : [
    mk(research, { daily: "0.1", perTx: "0.04", spent: "0.06", balance: 420_000_000 }),
    mk(trading, { daily: "0.5", perTx: "0.2", spent: "0.1", balance: 300_000_000, paused: true }),
    { ...mk(hosting, { daily: "0.05", perTx: "0.02", spent: "0.005", balance: 80_000_000 }), legacy: true },
  ];
  const registry: AgentEntry[] = kind === "empty"
    ? [{ address: research.toBase58(), name: "Agent 1", color: "#14f195", kind: "default" }]
    : [
      { address: research.toBase58(), name: "Research bot", color: "#14f195", kind: "default" },
      { address: trading.toBase58(), name: "Trading bot", color: "#ffb547", kind: "managed" },
      { address: hosting.toBase58(), name: "Hosting payer", color: "#00d4ff", kind: "external" },
    ];

  const err = (code: number, name: string, msg: string) => ({ ok: false, blocked: { code, name, msg }, error: msg });

  return {
    marker: PREVIEW_MARKER,
    kind,
    owner,
    aiEnabled: false,
    serverAgents: [
      { address: research.toBase58(), balance: 99_950_000, kind: "default" },
      { address: trading.toBase58(), balance: 4_000_000, kind: "managed" },
    ],
    registry,
    leashes,
    understand: async (text) => parseWithoutAI(text),
    pay: async (agent, recipient, amountSol) => {
      await new Promise((r) => setTimeout(r, 700));
      const state = leashes.find((l) => l.account.agent.toBase58() === agent);
      if (!state) return { ok: false, error: "No leash" };
      const a = state.account;
      const amount = solToLamports(amountSol);
      if (a.paused) return err(6000, "Paused", "The leash is paused");
      if (!a.allowlist.some((k) => k.toBase58() === recipient)) return err(6001, "RecipientNotAllowed", "The recipient is not in the allowlist");
      if (amount.gt(a.perTxLimit)) return err(6002, "OverTxLimit", "The amount is above the per-transaction limit");
      state.now = Math.floor(Date.now() / 1000);
      const total = spentLast24h(state).add(amount);
      if (total.gt(a.dailyLimit)) return err(6003, "OverDailyLimit", "This payment would go over the daily limit");
      const slot = Math.floor(state.now / HOUR_SECONDS) % WINDOW_HOURS;
      a.hourlySpent[slot] = a.hourlySpent[slot].add(amount);
      a.spentToday = total;
      state.balance -= Number(amount.toString());
      return { ok: true };
    },
  };
}
