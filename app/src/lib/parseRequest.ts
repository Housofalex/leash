// Simple NON-AI reader for payment requests like "pay 0.05 SOL to <address> for hosting".
// Used when no ANTHROPIC_API_KEY is set (or the AI call fails), so the app always works.
import { isAddress } from "./leash";

export type PaymentIntent = {
  amountSol: string;   // as text, e.g. "0.05"
  recipient: string;   // Solana address
  purpose: string;     // e.g. "hosting" (can be empty)
  explanation: string; // one plain-English sentence for the human
  source: "ai" | "fallback";
  note?: string;       // e.g. why the AI was not used
};

// Solana addresses are 32-44 characters of "base58" (no 0, O, I or l).
const ADDRESS_RE = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;
// A number followed by "SOL", e.g. "0.05 SOL", "1sol", "0,5 sol".
const AMOUNT_RE = /(\d+(?:[.,]\d+)?)\s*sol\b/i;

export function parseWithoutAI(text: string): PaymentIntent | { error: string } {
  const address = (text.match(ADDRESS_RE) ?? []).find(isAddress);
  const amountMatch = text.match(AMOUNT_RE);
  if (!amountMatch) return { error: 'I could not find an amount. Write it like "0.05 SOL".' };
  if (!address) return { error: "I could not find a valid Solana address in your message." };

  const amountSol = amountMatch[1].replace(",", ".");
  // Everything after "for" is the purpose, e.g. "... for hosting" -> "hosting".
  const purpose = (text.match(/\bfor\s+(.+)$/i)?.[1] ?? "").replace(address, "").trim().replace(/[.!]+$/, "");
  return {
    amountSol,
    recipient: address,
    purpose,
    explanation: `Pay ${amountSol} SOL to ${address.slice(0, 4)}…${address.slice(-4)}${purpose ? ` for ${purpose}` : ""}.`,
    source: "fallback",
  };
}
