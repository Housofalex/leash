// POST /api/agent/invoice { url }  (Authorization: Bearer <session>)
// Reads an invoice page with Firecrawl and returns a payment intent for the owner to confirm.
// Never pays; the owner confirms and the on-chain rules still apply.
import { parseInvoiceUrl } from "@/lib/invoice";
import { invoiceEnabled, readInvoice } from "@/lib/server/invoice";
import { clientIp, consumeBudget, jsonError, rateLimit, readJson, sessionOwner } from "@/lib/server/security";

// Upper bound for this function on serverless hosts (seconds).
export const maxDuration = 60;

export async function POST(request: Request) {
  const limited = await rateLimit(`invoice:ip:${clientIp(request)}`, 10, 60_000);
  if (limited) return limited;
  const owner = await sessionOwner(request);
  if (!owner) return jsonError(401, "Sign in with your wallet first.");
  if (!invoiceEnabled()) return jsonError(503, "Invoice reading is not set up on this server.");
  const ownerLimited = await rateLimit(`invoice:owner:${owner.toBase58()}`, 6, 60_000);
  if (ownerLimited) return ownerLimited;

  const body = await readJson<{ url?: unknown }>(request, 4096);
  const url = parseInvoiceUrl(body?.url);
  if ("error" in url) return jsonError(400, url.error);
  if (!(await consumeBudget("invoice", owner))) return jsonError(429, "Today's invoice limit is reached.");

  try {
    return Response.json(await readInvoice(url), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("invoice read failed", err instanceof Error ? err.message : err);
    return jsonError(502, "The invoice page could not be read. Check the link and try again.");
  }
}
