// POST /api/agent/pay { owner, recipient, amountSol }
// Signs agent_pay server-side with the agent key; the on-chain program decides.
import { PublicKey, Transaction, type TransactionError } from "@solana/web3.js";
import { loadAgentKeypair, serverConnection } from "@/lib/agent.server";
import { findLeashAddress, findLeashError, isAddress, readOnlyProgram, solToLamports } from "@/lib/leash";

export async function POST(request: Request) {
  let body: { owner?: string; recipient?: string; amountSol?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Body must be JSON" }, { status: 400 });
  }
  const { owner, recipient, amountSol } = body;
  if (!owner || !isAddress(owner)) return Response.json({ ok: false, error: "Invalid owner address" }, { status: 400 });
  if (!recipient || !isAddress(recipient)) return Response.json({ ok: false, error: "Invalid recipient address" }, { status: 400 });
  let amount;
  try {
    amount = solToLamports(String(amountSol));
    if (amount.isZero()) throw new Error("Amount must be more than 0");
  } catch (err) {
    return Response.json({ ok: false, error: (err as Error).message }, { status: 400 });
  }

  try {
    const agent = await loadAgentKeypair();
    const leash = findLeashAddress(new PublicKey(owner), agent.publicKey);

    // Fail fast rather than send a transaction that cannot succeed.
    if (!(await serverConnection.getAccountInfo(leash))) {
      return Response.json({ ok: false, error: "No Leash found for this owner and agent. Create one first." }, { status: 404 });
    }

    const program = readOnlyProgram(serverConnection);
    const instruction = await program.methods
      .agentPay(amount)
      .accountsPartial({ leash, agent: agent.publicKey, recipient: new PublicKey(recipient) })
      .instruction();

    const { blockhash, lastValidBlockHeight } = await serverConnection.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: agent.publicKey, blockhash, lastValidBlockHeight }).add(instruction);
    tx.sign(agent);

    // skipPreflight: let the program itself reject the payment on-chain, so the failed
    // transaction is visible on the explorer as proof. A rejection costs only the fee.
    const signature = await serverConnection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
    const txError = await waitForConfirmation(signature, lastValidBlockHeight);

    if (txError) {
      const leashErr = findLeashError(txError);
      return Response.json({
        ok: false,
        signature,
        blocked: leashErr ?? null,
        error: leashErr ? leashErr.msg : `Transaction failed: ${JSON.stringify(txError)}`,
      });
    }
    return Response.json({ ok: true, signature });
  } catch (err) {
    console.error("agent pay failed", err);
    // Some Leash errors surface as exceptions; still report them as blocks.
    const leashErr = findLeashError(err);
    if (leashErr) return Response.json({ ok: false, blocked: leashErr, error: leashErr.msg });
    return Response.json({ ok: false, error: (err as Error)?.message ?? String(err) }, { status: 500 });
  }
}

// Polls getSignatureStatuses: more reliable than websockets on the public devnet RPC.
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
