// POST /api/agent/pay  { owner, recipient, amountSol }
// The SERVER signs `agent_pay` with the agent's key. The key never goes to the browser.
// The program on Solana decides if the payment is allowed; we just report its answer.
import { PublicKey, Transaction, type TransactionError } from "@solana/web3.js";
import { loadAgentKeypair, serverConnection } from "@/lib/agent.server";
import { findLeashAddress, findLeashError, isAddress, readOnlyProgram, solToLamports } from "@/lib/leash";

export async function POST(request: Request) {
  // 1. Read and check the input.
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

    // 2. No Leash yet? Say so clearly instead of sending a doomed transaction.
    if (!(await serverConnection.getAccountInfo(leash))) {
      return Response.json({ ok: false, error: "No Leash found for this owner and agent. Create one first." }, { status: 404 });
    }

    // 3. Build the agent_pay instruction (same accounts as in the Rust program).
    const program = readOnlyProgram(serverConnection);
    const instruction = await program.methods
      .agentPay(amount)
      .accountsPartial({ leash, agent: agent.publicKey, recipient: new PublicKey(recipient) })
      .instruction();

    // 4. The agent signs and pays the network fee.
    const { blockhash, lastValidBlockHeight } = await serverConnection.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: agent.publicKey, blockhash, lastValidBlockHeight }).add(instruction);
    tx.sign(agent);

    // 5. Send it. skipPreflight = do NOT pre-check on the RPC: we want the program on
    //    Solana itself to judge (and, if needed, reject) it, so the failed transaction
    //    is visible on the explorer as proof. A rejected try costs only the tiny fee.
    const signature = await serverConnection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
    const txError = await waitForConfirmation(signature, lastValidBlockHeight);

    if (txError) {
      // 6. Rejected on-chain: find out which Leash rule said no.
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
    // Even here, if a Leash rule is mentioned, report it as a block.
    const leashErr = findLeashError(err);
    if (leashErr) return Response.json({ ok: false, blocked: leashErr, error: leashErr.msg });
    return Response.json({ ok: false, error: (err as Error)?.message ?? String(err) }, { status: 500 });
  }
}

// Wait until the transaction is confirmed by asking the RPC every 0.8 s
// (simple polling: more reliable on the free public devnet RPC than websockets).
// Returns the on-chain error (if the program rejected it) or null (success).
async function waitForConfirmation(signature: string, lastValidBlockHeight: number): Promise<TransactionError | null> {
  for (;;) {
    const { value } = await serverConnection.getSignatureStatuses([signature]);
    const status = value[0];
    if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
      return status.err;
    }
    if (status?.err) return status.err;
    // Too old: the transaction can no longer land.
    if ((await serverConnection.getBlockHeight("confirmed")) > lastValidBlockHeight) {
      throw new Error("The transaction expired before it was confirmed. Please try again.");
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
}
