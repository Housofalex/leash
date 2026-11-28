// POST /api/agent/pay { agent, recipient, amountSol }   (Authorization: Bearer <session>)
// Signs agent_pay server-side with the agent key; the on-chain program decides.
// The owner is taken from the wallet session, never from the request body.
import { Transaction, type TransactionError } from "@solana/web3.js";
import { after } from "next/server";
import { agentKeypairFor, serverConnection } from "@/lib/agent.server";
import { findLeashAddress, findLeashError, readOnlyProgram, solToLamports } from "@/lib/leash";
import { logActivity } from "@/lib/server/activity";
import { clientIp, jsonError, parsePublicKey, rateLimit, readJson, sessionOwner } from "@/lib/server/security";

// Upper bound for this function on serverless hosts (seconds).
export const maxDuration = 60;

const SOL_AMOUNT = /^\d{1,9}(\.\d{1,9})?$/;

export async function POST(request: Request) {
  const limited = await rateLimit(`pay:ip:${clientIp(request)}`, 12, 60_000);
  if (limited) return limited;

  const owner = await sessionOwner(request);
  if (!owner) return jsonError(401, "Sign in with your wallet first.");
  const ownerLimited = await rateLimit(`pay:owner:${owner.toBase58()}`, 20, 60_000);
  if (ownerLimited) return ownerLimited;

  const body = await readJson<{ agent?: unknown; recipient?: unknown; amountSol?: unknown }>(request);
  if (!body) return jsonError(400, "Invalid request body.");
  const agentKey = parsePublicKey(body.agent);
  const recipient = parsePublicKey(body.recipient);
  if (!agentKey) return jsonError(400, "Invalid agent address.");
  if (!recipient) return jsonError(400, "Invalid recipient address.");
  const amountText = typeof body.amountSol === "string" ? body.amountSol.trim() : "";
  if (!SOL_AMOUNT.test(amountText)) return jsonError(400, "Invalid amount.");
  const amount = solToLamports(amountText);
  if (amount.isZero()) return jsonError(400, "Amount must be more than 0.");

  try {
    const agent = await agentKeypairFor(owner, agentKey);
    if (!agent) return jsonError(403, "This agent is not managed by this app for your wallet.");

    // The PDA is derived from the session owner, so only that wallet's leash can be used.
    const leash = findLeashAddress(owner, agent.publicKey);
    if (!(await serverConnection.getAccountInfo(leash))) {
      return jsonError(404, "No leash found for this wallet and agent. Create one first.");
    }

    const program = readOnlyProgram(serverConnection);
    const instruction = await program.methods
      .agentPay(amount)
      .accountsPartial({ leash, agent: agent.publicKey, recipient })
      .instruction();

    const { blockhash, lastValidBlockHeight } = await serverConnection.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: agent.publicKey, blockhash, lastValidBlockHeight }).add(instruction);
    tx.sign(agent);

    // skipPreflight: let the program itself reject the payment on-chain, so the failed
    // transaction is visible on the explorer as proof. A rejection costs only the fee.
    const signature = await serverConnection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
    const txError = await waitForConfirmation(signature, lastValidBlockHeight);

    const noStore = { headers: { "Cache-Control": "no-store" } };
    const entry = {
      owner: owner.toBase58(), agent: agent.publicKey.toBase58(), kind: "payment" as const,
      amountLamports: amount.toString(), recipient: recipient.toBase58(), signature,
    };
    if (txError) {
      const leashErr = findLeashError(txError);
      after(() => logActivity({
        ...entry, result: leashErr ? "blocked" : "failed", reason: leashErr ? leashErr.name : "The transaction failed on-chain.",
      }));
      return Response.json({
        ok: false,
        signature,
        blocked: leashErr ?? null,
        error: leashErr ? leashErr.msg : "The transaction failed on-chain.",
      }, noStore);
    }
    after(() => logActivity({ ...entry, result: "ok" }));
    return Response.json({ ok: true, signature }, noStore);
  } catch (err) {
    console.error("agent pay failed", err);
    const leashErr = findLeashError(err);
    if (leashErr) {
      after(() => logActivity({
        owner: owner.toBase58(), agent: agentKey.toBase58(), kind: "payment", result: "blocked",
        amountLamports: amount.toString(), recipient: recipient.toBase58(), reason: leashErr.name,
      }));
      return Response.json({ ok: false, blocked: leashErr, error: leashErr.msg });
    }
    return jsonError(500, "The payment could not be sent. Please try again.");
  }
}

// Polls the signature status (more reliable on the public devnet RPC than websockets).
// Returns the on-chain error, or null on success.
async function waitForConfirmation(signature: string, lastValidBlockHeight: number): Promise<TransactionError | null> {
  for (;;) {
    const { value } = await serverConnection.getSignatureStatuses([signature]);
    const status = value[0];
    if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
      return status.err;
    }
    if (status?.err) return status.err;
    if ((await serverConnection.getBlockHeight("confirmed")) > lastValidBlockHeight) {
      throw new Error("The transaction expired before it was confirmed. Please try again.");
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
}
