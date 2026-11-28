// Checks how owner transactions become activity entries, and how saved and session entries
// merge (no network or database needed).
// Usage (from app/): npm run test:activity
import { AnchorProvider, type Wallet } from "@anchor-lang/core";
import { Connection, Keypair, SystemProgram } from "@solana/web3.js";
import BN from "bn.js";
import assert from "node:assert/strict";
import { fromSaved, mergeActivity, type LogEntry } from "../src/lib/activity";
import { findLeashAddress, walletProgram } from "../src/lib/leash";
import { describeOwnerInstruction } from "../src/lib/server/activity";

const owner = Keypair.generate();
const agent = Keypair.generate().publicKey;
const other = Keypair.generate().publicKey;
const leash = findLeashAddress(owner.publicKey, agent);
const wallet = { publicKey: owner.publicKey } as Wallet;
const program = walletProgram(new AnchorProvider(new Connection("http://127.0.0.1:1"), wallet, {}));
const o = owner.publicKey;

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`ok  ${name}`);
}

(async () => {
  await check("owner instructions are recognised with their amounts", async () => {
    const dep = await program.methods.deposit(new BN(500_000_000)).accountsPartial({ owner: o, leash, systemProgram: SystemProgram.programId }).instruction();
    assert.deepEqual(describeOwnerInstruction(dep, o, agent), { agent: agent.toBase58(), kind: "deposit", amountLamports: "500000000" });
    const wd = await program.methods.withdraw(new BN(7)).accountsPartial({ owner: o, leash }).instruction();
    assert.equal(describeOwnerInstruction(wd, o, agent)?.amountLamports, "7");
    const pause = await program.methods.setPaused(true).accountsPartial({ owner: o, leash }).instruction();
    const unpause = await program.methods.setPaused(false).accountsPartial({ owner: o, leash }).instruction();
    assert.equal(describeOwnerInstruction(pause, o, agent)?.kind, "pause");
    assert.equal(describeOwnerInstruction(unpause, o, agent)?.kind, "unpause");
    const rules = await program.methods.updateRules(new BN(1), new BN(1), [other]).accountsPartial({ owner: o, leash }).instruction();
    assert.equal(describeOwnerInstruction(rules, o, agent)?.kind, "rules");
    const create = await program.methods.createLeash(agent, new BN(1), new BN(1), []).accountsPartial({ owner: o, leash, systemProgram: SystemProgram.programId }).instruction();
    assert.equal(describeOwnerInstruction(create, o, agent)?.kind, "leash_created");
    const close = await program.methods.closeLeash().accountsPartial({ owner: o, leash }).instruction();
    assert.equal(describeOwnerInstruction(close, o, agent)?.kind, "leash_closed");
  });

  await check("a fee top-up to the agent key is recognised", () => {
    const ix = SystemProgram.transfer({ fromPubkey: o, toPubkey: agent, lamports: 50_000_000 });
    assert.deepEqual(describeOwnerInstruction(ix, o, agent), { agent: agent.toBase58(), kind: "fee_topup", amountLamports: "50000000" });
    assert.equal(describeOwnerInstruction(SystemProgram.transfer({ fromPubkey: o, toPubkey: other, lamports: 1 }), o, agent), null);
  });

  await check("instructions for another agent's or another owner's leash are ignored", async () => {
    const otherLeash = findLeashAddress(o, other);
    const dep = await program.methods.deposit(new BN(1)).accountsPartial({ owner: o, leash: otherLeash, systemProgram: SystemProgram.programId }).instruction();
    assert.equal(describeOwnerInstruction(dep, o, agent), null);
    const stranger = Keypair.generate().publicKey;
    const theirs = await program.methods.setPaused(true).accountsPartial({ owner: stranger, leash: findLeashAddress(stranger, agent) }).instruction();
    assert.equal(describeOwnerInstruction(theirs, o, agent), null);
  });

  await check("agent payments are not accepted as owner actions", async () => {
    const pay = await program.methods.agentPay(new BN(1)).accountsPartial({ leash, agent, recipient: other }).instruction();
    assert.equal(describeOwnerInstruction(pay, o, agent), null);
  });

  await check("saved entries read well and replace session entries with the same signature", () => {
    const sig = "5".repeat(88);
    const saved = fromSaved({
      id: 1, createdAt: "2026-11-28T10:00:00Z", agent: agent.toBase58(), kind: "payment", result: "blocked",
      amountLamports: "200000000", recipient: other.toBase58(), reason: "OverTxLimit", signature: sig,
    });
    assert.match(saved.label, /^Payment 0\.2 SOL to /);
    assert.match(saved.detail ?? "", /^Blocked by Leash: /);
    const local: LogEntry[] = [
      { id: "a", at: Date.parse("2026-11-28T10:00:01Z"), label: "Agent: pay", result: "blocked", group: "payment", signature: sig },
      { id: "b", at: Date.parse("2026-11-28T11:00:00Z"), label: "Deposit", result: "ok", group: "owner", signature: "4".repeat(88) },
      { id: "c", at: Date.parse("2026-11-28T09:00:00Z"), label: "Pause", result: "failed", group: "owner" },
    ];
    assert.deepEqual(mergeActivity([saved], local).map((e) => e.id), ["b", "saved-1", "c"]);
  });

  console.log(`\n${passed} checks passed`);
})().catch((err) => { console.error(err); process.exit(1); });
