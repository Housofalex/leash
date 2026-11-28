// Devnet end-to-end test for several agents per owner, through the running app's API.
// Owner = Solana CLI wallet. Creates (or reuses) an app-managed agent, gives it its own leash,
// checks that its rules and pause are independent of the default agent, then closes its leash.
// Usage (from app/, with npm run dev running): npm run smoke:multi
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, sendAndConfirmTransaction, SystemProgram, Transaction } from "@solana/web3.js";
import assert from "node:assert/strict";
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { findLeashAddress, RPC_URL, solToLamports, walletProgram } from "../src/lib/leash";

const APP = process.env.APP_URL ?? "http://localhost:3000";

async function api(path: string, token: string, body?: unknown) {
  const res = await fetch(`${APP}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

async function main() {
  const owner = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(`${homedir()}/.config/solana/id.json`, "utf8"))));
  const connection = new Connection(RPC_URL, "confirmed");
  const program = walletProgram(new AnchorProvider(connection, new Wallet(owner), { commitment: "confirmed" }));
  const o = owner.publicKey;

  // Wallet sign-in.
  const ch = await (await fetch(`${APP}/api/auth/challenge`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ owner: o.toBase58() }),
  })).json();
  const pkcs8 = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(owner.secretKey.slice(0, 32))]);
  const signature = sign(null, Buffer.from(ch.message, "utf8"), createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" })).toString("base64");
  const { token } = await (await fetch(`${APP}/api/auth/verify`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ owner: o.toBase58(), nonce: ch.nonce, signature }),
  })).json();

  const agentsRes = (await api("/api/agents", token)).data;
  const storage = Boolean(agentsRes.storage);
  const list = agentsRes.agents as { address: string; kind: string }[];
  const defaultAgent = new PublicKey(list.find((a) => a.kind === "default")!.address);
  let managed = list.find((a) => a.kind === "managed")?.address;
  if (!managed) managed = (await api("/api/agents", token, {})).data.address as string;
  const m = new PublicKey(managed);
  console.log("managed agent:", m.toBase58());

  if ((await connection.getBalance(m)) < 10_000_000) {
    await sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: o, toPubkey: m, lamports: 20_000_000 })), [owner]);
    console.log("ok  funded 0.02 SOL for fees");
  }

  const shop = Keypair.generate().publicKey;
  const leash = findLeashAddress(o, m);
  if (!(await connection.getAccountInfo(leash))) {
    await program.methods.createLeash(m, solToLamports("0.05"), solToLamports("0.02"), [shop])
      .accountsPartial({ owner: o, leash, systemProgram: SystemProgram.programId }).rpc();
  } else {
    await program.methods.updateRules(solToLamports("0.05"), solToLamports("0.02"), [shop]).accountsPartial({ owner: o, leash }).rpc();
    await program.methods.setPaused(false).accountsPartial({ owner: o, leash }).rpc();
  }
  const depositSig = await program.methods.deposit(solToLamports("0.05")).accountsPartial({ owner: o, leash, systemProgram: SystemProgram.programId }).rpc();
  // With storage on, the server checks the transaction on-chain before logging it.
  const logged = await api("/api/activity", token, { agent: m.toBase58(), signature: depositSig });
  assert.equal(logged.status, 200, JSON.stringify(logged.data));
  if (storage) assert.equal(logged.data.ok, true, JSON.stringify(logged.data));
  else assert.equal(logged.data.enabled, false);
  console.log("ok  managed agent has its own leash (0.05 daily, 0.02 per payment)");

  const pay = (agent: PublicKey, amountSol: string, to: PublicKey) =>
    api("/api/agent/pay", token, { agent: agent.toBase58(), recipient: to.toBase58(), amountSol });

  const paid = await pay(m, "0.01", shop);
  assert.equal(paid.data.ok, true, JSON.stringify(paid.data));
  console.log("ok  managed agent paid 0.01 SOL:", paid.data.signature);

  const over = await pay(m, "0.03", shop);
  assert.equal(over.data.blocked?.name, "OverTxLimit");
  console.log("ok  managed agent blocked by its own per-payment limit");

  const pauseSig = await program.methods.setPaused(true).accountsPartial({ owner: o, leash }).rpc();
  if (storage) assert.equal((await api("/api/activity", token, { agent: m.toBase58(), signature: pauseSig })).data.ok, true);
  const paused = await pay(m, "0.01", shop);
  assert.equal(paused.data.blocked?.name, "Paused");
  const defaultLeash = await program.account.leash.fetch(findLeashAddress(o, defaultAgent));
  assert.equal(defaultLeash.paused, false);
  console.log("ok  pausing the managed agent does not pause the default agent");

  if (storage) {
    await new Promise((r) => setTimeout(r, 1500));
    const entries = (await api(`/api/activity?agent=${m.toBase58()}&limit=20`, token)).data.entries as
      { kind: string; result: string; reason: string | null; signature: string | null; amountLamports: string | null }[];
    const has = (f: (e: (typeof entries)[number]) => boolean, what: string) => assert.ok(entries.some(f), `missing ${what} in activity`);
    has((e) => e.kind === "payment" && e.result === "ok" && e.signature === paid.data.signature && e.amountLamports === "10000000", "payment");
    has((e) => e.kind === "payment" && e.result === "blocked" && e.reason === "OverTxLimit", "OverTxLimit block");
    has((e) => e.kind === "payment" && e.result === "blocked" && e.reason === "Paused", "Paused block");
    has((e) => e.kind === "deposit" && e.signature === depositSig && e.amountLamports === "50000000", "deposit");
    has((e) => e.kind === "pause" && e.signature === pauseSig, "pause");
    console.log("ok  payments, blocks, deposit and pause are in the saved activity log");
  }

  await program.methods.closeLeash().accountsPartial({ owner: o, leash }).rpc();
  assert.equal(await connection.getAccountInfo(leash), null);
  console.log("ok  managed agent's leash closed, SOL returned to the owner");
  console.log("\nALL GOOD");
}

main().catch((err) => { console.error("FAILED:", err.stack ?? err); process.exit(1); });
