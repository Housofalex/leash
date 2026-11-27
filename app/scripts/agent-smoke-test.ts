// Devnet end-to-end test of the agent side via the app's /api/agent/pay.
// Expects RecipientNotAllowed, OverTxLimit, Paused and OverDailyLimit.
// Requires the app running (npm run dev) and a Leash created by `npm run smoke:owner`.
// Usage (from app/): npm run smoke:agent
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { Connection, Keypair } from "@solana/web3.js";
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { findLeashAddress, lamportsToSol, RPC_URL, walletProgram } from "../src/lib/leash";

const APP = process.env.APP_URL ?? "http://localhost:3000";

let token = "";
let agentAddress = "";

// Wallet sign-in, as Phantom would do it: sign the server's challenge with the owner key.
async function signIn(owner: Keypair) {
  const ch = await (await fetch(`${APP}/api/auth/challenge`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ owner: owner.publicKey.toBase58() }),
  })).json();
  const pkcs8 = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(owner.secretKey.slice(0, 32))]);
  const signature = sign(null, Buffer.from(ch.message, "utf8"), createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" }));
  const res = await (await fetch(`${APP}/api/auth/verify`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ owner: owner.publicKey.toBase58(), nonce: ch.nonce, signature: signature.toString("base64") }),
  })).json();
  if (!res.token) throw new Error(`sign-in failed: ${JSON.stringify(res)}`);
  token = res.token;
}

async function pay(_owner: string, recipient: string, amountSol: string, auth = true) {
  const res = await fetch(`${APP}/api/agent/pay`, {
    method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ agent: agentAddress, recipient, amountSol }),
  });
  return (await res.json()) as { ok: boolean; signature?: string; blocked?: { name: string }; error?: string };
}

let failures = 0;
function expect(name: string, got: { ok: boolean; blocked?: { name: string }; error?: string; signature?: string }, want: string) {
  const actual = got.ok ? "ok" : got.blocked?.name ?? `error: ${got.error}`;
  const pass = actual === want;
  if (!pass) failures++;
  console.log(`${pass ? "✓" : "✕"} ${name}: expected ${want}, got ${actual}` +
    (got.signature ? `  https://explorer.solana.com/tx/${got.signature}?cluster=devnet` : ""));
}

async function main() {
  // Owner = Solana CLI wallet, used only to pause/unpause. Secrets are never printed.
  const owner = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(`${homedir()}/.config/solana/id.json`, "utf8"))));
  agentAddress = (await (await fetch(`${APP}/api/agents`)).json()).agents[0].address;
  const connection = new Connection(RPC_URL, "confirmed");
  const program = walletProgram(new AnchorProvider(connection, new Wallet(owner), { commitment: "confirmed" }));
  const leash = findLeashAddress(owner.publicKey, new (await import("@solana/web3.js")).PublicKey(agentAddress));
  const state = await program.account.leash.fetch(leash);
  const shop = state.allowlist[0].toBase58();
  const o = owner.publicKey.toBase58();
  const perTx = lamportsToSol(state.perTxLimit);
  console.log(`leash ${leash.toBase58()}: daily ${lamportsToSol(state.dailyLimit)}, per-tx ${perTx}, spent ${lamportsToSol(state.spentToday)}`);

  // Without a wallet session the agent must refuse to act.
  const anon = await pay(owner.publicKey.toBase58(), Keypair.generate().publicKey.toBase58(), "0.001", false);
  expect("no session", anon, "error: Sign in with your wallet first.");
  await signIn(owner);

  expect("stranger", await pay(o, Keypair.generate().publicKey.toBase58(), "0.001"), "RecipientNotAllowed");
  expect("over per-tx", await pay(o, shop, lamportsToSol(state.perTxLimit.addn(1))), "OverTxLimit");

  await program.methods.setPaused(true).accountsPartial({ owner: owner.publicKey, leash }).rpc();
  expect("while paused", await pay(o, shop, "0.001"), "Paused");
  await program.methods.setPaused(false).accountsPartial({ owner: owner.publicKey, leash }).rpc();

  // Spend per-tx sized payments until the daily limit stops us.
  for (let i = 0; i < 20; i++) {
    const r = await pay(o, shop, perTx);
    if (!r.ok) { expect("daily limit reached", r, "OverDailyLimit"); break; }
    console.log(`  paid ${perTx} SOL  https://explorer.solana.com/tx/${r.signature}?cluster=devnet`);
  }
  console.log(failures === 0 ? "ALL GOOD" : `${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => { console.error(err); process.exit(1); });
