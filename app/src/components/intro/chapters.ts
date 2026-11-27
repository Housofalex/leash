import type { Shot } from "../three/LeashScene";

export type Chapter = {
  title: string;
  sub?: string;
  shot: Shot;
  attached: number;
  rules: number;
  checker: number;
  drift: number;
  alarm: number;
  hold: number; // ms the autoplay stays on this chapter
};

const base = { attached: 1, rules: 1, checker: 1, drift: 0, alarm: 0 };

export const PAY_CHAPTER = 5;
export const SNAP_CHAPTER = 7;

export const CHAPTERS: Chapter[] = [
  { ...base, attached: 0, rules: 0, checker: 0, hold: 0,
    title: "Your wallet. On a leash.",
    sub: "Spending rules for AI agents and trading bots, enforced by Solana itself.",
    shot: { pos: [0, 0.7, 9], look: [0, 0, 0] } },
  { ...base, attached: 0, rules: 0, checker: 0, hold: 5200,
    title: "Copy-trading bots and AI agents want access to your wallet.",
    shot: { pos: [4.4, 0.9, 4.6], look: [2.1, 0.1, 0] } },
  { ...base, attached: 0, rules: 0, checker: 0, drift: 1, alarm: 1, hold: 5200,
    title: "Give them your keys, and they can spend everything.",
    shot: { pos: [-1.2, 1.6, 5.6], look: [-1.2, 0, 0] } },
  { ...base, rules: 0, checker: 0, hold: 4800,
    title: "Leash puts them on a rope.",
    sub: "Your SOL stays in a vault that only a Solana program can open.",
    shot: { pos: [0, 2.6, 6.8], look: [0, -0.1, 0] } },
  { ...base, checker: 0, hold: 6200,
    title: "You set the rules.",
    sub: "A daily limit, a limit per payment, and the only addresses it may pay.",
    shot: { pos: [0.4, 0.9, 5.4], look: [0, -0.25, 0] } },
  { ...base, hold: 6800,
    title: "Every payment travels the rope.",
    sub: "Solana checks each one against your rules before any SOL moves.",
    shot: { pos: [-1.8, 1.3, 5.8], look: [0.2, -0.2, 0] } },
  { ...base, hold: 3800,
    title: "Then the agent tries to take more.",
    shot: { pos: [3.6, 0.8, 4.2], look: [1.9, 0, 0] } },
  { ...base, hold: 6200,
    title: "Blocked by Leash.",
    sub: "One payment can be at most 0.04 SOL. The agent tried 0.05 SOL, and Solana said no.",
    shot: { pos: [0, 1.1, 7.4], look: [0, 0, 0] } },
  { ...base, hold: 0,
    title: "No code can override it.",
    sub: "Not a bug, not a prompt injection, not a hacked agent. The rules live on-chain.",
    shot: { pos: [0, 0.4, 9.2], look: [0, -0.1, 0] } },
];
