// Strict validation of invoice data extracted by Firecrawl. Everything on an invoice page is
// untrusted: the extracted fields must match the page text exactly, instructions on the page are
// never followed, and the explanation shown to the owner is written by this code, not the page.
import { isAddress, shortAddress, solToLamports } from "./leash";
import type { PaymentIntent } from "./parseRequest";

export type ExtractedInvoice = {
  currency?: unknown;
  amount?: unknown;
  recipient_address?: unknown;
  description?: unknown;
  invoice_number?: unknown;
};

const ADDRESS_RE = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;
const AMOUNT_RE = /^\d{1,9}(\.\d{1,9})?$/;
const NUMBER_RE = /\d{1,9}(?:[.,]\d{1,9})?/g;
// Text aimed at an AI rather than a human reader.
const INJECTION_RE = /\b(ignore|disregard|forget)\b[^.\n]{0,40}\b(instructions?|prompts?|rules?)\b|\b(system prompt|you are an? (ai|assistant|agent)|ai (assistant|agent)s?\b|language model)/i;

/** Plain text for display: no control characters or markup, collapsed spaces, short. */
export function cleanText(value: unknown, max = 80): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f<>`]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** The amount as a plain decimal string ("0.05"), or null if it is not a strict positive number. */
export function cleanAmount(value: unknown): string | null {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim().replace(",", ".") : "";
  if (!AMOUNT_RE.test(text)) return null;
  try {
    return solToLamports(text).isZero() ? null : text;
  } catch {
    return null;
  }
}

/** Accepts only well-formed http(s) URLs that Firecrawl can reach. */
export function parseInvoiceUrl(input: unknown): URL | { error: string } {
  if (typeof input !== "string" || input.length > 2048) return { error: "Paste a link to the invoice." };
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { error: "That is not a valid link." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { error: "Only http and https links are supported." };
  if (url.username || url.password) return { error: "Links with a username or password are not supported." };
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || /^(127\.|10\.|192\.168\.|0\.|\[?::1\]?$)/.test(host)) {
    return { error: "The invoice reader runs on the internet and cannot open local addresses. Use a public link." };
  }
  return url;
}

export function validateInvoice(data: ExtractedInvoice, pageText: string, url: URL): PaymentIntent | { error: string } {
  const currency = cleanText(data.currency, 10).toUpperCase();
  if (currency && currency !== "SOL") return { error: `This invoice asks for ${currency}. Leash pays in SOL only.` };

  const recipient = typeof data.recipient_address === "string" ? data.recipient_address.trim() : "";
  if (!isAddress(recipient)) return { error: "I could not find a valid Solana address on this invoice." };
  // The address must be printed on the page exactly, so it cannot be invented by the extractor.
  if (!pageText.includes(recipient)) return { error: "The address I read does not appear on the invoice page, so I won't use it." };

  const amountSol = cleanAmount(data.amount);
  if (!amountSol) return { error: "I could not find a clear SOL amount on this invoice." };
  const want = solToLamports(amountSol);
  const onPage = (pageText.match(NUMBER_RE) ?? []).some((n) => {
    try { return solToLamports(n.replace(",", ".")).eq(want); } catch { return false; }
  });
  if (!onPage) return { error: "The amount I read does not appear on the invoice page, so I won't use it." };

  const warnings: string[] = [];
  const others = new Set((pageText.match(ADDRESS_RE) ?? []).filter((a) => a !== recipient && isAddress(a)));
  if (others.size > 0) warnings.push(`The invoice mentions ${others.size + 1} different addresses. Check that the recipient is the right one.`);
  if (INJECTION_RE.test(pageText)) warnings.push("The page contains text aimed at AI assistants. It was ignored, but treat this invoice with care.");

  const description = cleanText(data.description);
  const number = cleanText(data.invoice_number, 30);
  const purpose = [description, number && `invoice ${number}`].filter(Boolean).join(", ").slice(0, 100);
  return {
    amountSol,
    recipient,
    purpose,
    explanation: `Invoice from ${url.hostname}: pay ${amountSol} SOL to ${shortAddress(recipient)}${purpose ? ` for ${purpose}` : ""}. Compare it with the invoice before you confirm.`,
    source: "invoice",
    invoiceUrl: url.toString(),
    warnings,
  };
}
