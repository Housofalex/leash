// POST /api/agent/understand  { text }
// Parses a free-text request into a payment intent for the owner to confirm.
// Uses Claude when ANTHROPIC_API_KEY is set, otherwise the regex parser. Never pays.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { aiEnabled } from "@/lib/agent.server";
import { isAddress, solToLamports } from "@/lib/leash";
import { parseWithoutAI, type PaymentIntent } from "@/lib/parseRequest";

const MODEL = "claude-haiku-4-5";

// Structured output schema, validated by the SDK.
const IntentSchema = z.object({
  is_payment_request: z.boolean(),
  amount_sol: z.string(),   // empty if missing
  recipient: z.string(),    // empty if missing
  purpose: z.string(),
  explanation: z.string(),
});

const SYSTEM_PROMPT = `You are the payment assistant of an AI agent whose wallet is controlled by "Leash", a Solana program that enforces spending rules on-chain.
The human types a request. Extract the payment they want:
- amount_sol: the amount in SOL as a plain decimal string (e.g. "0.05"). Empty string if no amount is given.
- recipient: the Solana address, copied character-for-character from the message. Never invent or fix an address. Empty string if none.
- purpose: a few words on what the payment is for (empty if not said).
- explanation: one or two short, friendly sentences in plain English telling the owner what will happen if they confirm, and anything odd (for example a very large amount, or a missing detail).
Set is_payment_request to false if the message is not asking to send SOL.`;

export async function POST(request: Request) {
  const { text } = (await request.json().catch(() => ({}))) as { text?: string };
  if (!text?.trim()) return Response.json({ error: "Type a request first." }, { status: 400 });
  if (text.length > 2000) return Response.json({ error: "That message is too long." }, { status: 400 });

  if (!aiEnabled()) return Response.json(parseWithoutAI(text));

  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const response = await client.messages.parse({
      model: MODEL,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: text }],
      output_config: { format: zodOutputFormat(IntentSchema) },
    });
    const out = response.parsed_output;
    if (!out) throw new Error(`No answer from the AI (stop reason: ${response.stop_reason})`);

    if (!out.is_payment_request) {
      return Response.json({ error: `The AI did not see a payment request here. ${out.explanation}` });
    }
    // Never trust the model: the address must be valid and appear verbatim in the input.
    if (!isAddress(out.recipient) || !text.includes(out.recipient)) {
      return Response.json({ error: `I could not find a valid recipient address in your message. ${out.explanation}` });
    }
    try {
      solToLamports(out.amount_sol);
    } catch {
      return Response.json({ error: `I could not find a clear SOL amount. ${out.explanation}` });
    }

    const intent: PaymentIntent = {
      amountSol: out.amount_sol,
      recipient: out.recipient,
      purpose: out.purpose,
      explanation: out.explanation,
      source: "ai",
    };
    return Response.json(intent);
  } catch (err) {
    // Fall back to the regex parser on any AI failure.
    let reason = "AI error";
    if (err instanceof Anthropic.AuthenticationError) reason = "the Anthropic API key was rejected";
    else if (err instanceof Anthropic.RateLimitError) reason = "the AI is rate-limited right now";
    else if (err instanceof Anthropic.APIError) reason = `AI error ${err.status ?? ""}`.trim();
    else if (err instanceof Error) reason = err.message;
    console.error("AI step failed, using fallback:", reason);
    const fallback = parseWithoutAI(text);
    return Response.json("error" in fallback ? fallback : { ...fallback, note: `AI not used: ${reason}` });
  }
}
