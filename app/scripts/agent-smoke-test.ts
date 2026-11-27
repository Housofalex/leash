// Devnet end-to-end test for the AGENT side, through the running app's API (/api/agent/pay).
// It checks that Leash blocks: RecipientNotAllowed, OverTxLimit, Paused, OverDailyLimit.
// Needs: the app running (npm run dev) and a Leash created by `npm run smoke:owner`.
// Run from the app folder:  npm run smoke:agent
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { Connection, Keypair } from "@solana/web3.js";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { findLeashAddress, lamportsToSol, RPC_URL, walletProgram } from "../src/lib/leash";

const APP = process.env.APP_URL ?? "http://localhost:3000";

async function pay(owner: string, recipient: string, amountSol: string) {
  const res = await fetch(`${APP}/api/agent/pay`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ owner, recipient, amountSol }),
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
  // The owner is the CLI wallet (only used here to pause/unpause). Secrets are never printed.
  const owner = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(`${homedir()}/.config/solana/id.json`, "utf8"))));
  const { address: agentAddress } = await (await fetch(`${APP}/api/agent`)).json();
  const connection = new Connection(RPC_URL, "confirmed");
  const program = walletProgram(new AnchorProvider(connection, new Wallet(owner), { commitment: "confirmed" }));
  const leash = findLeashAddress(owner.publicKey, new (await import("@solana/web3.js")).PublicKey(agentAddress));
  const state = await program.account.leash.fetch(leash);
  const shop = state.allowlist[0].toBase58();
  const o = owner.publicKey.toBase58();
  const perTx = lamportsToSol(state.perTxLimit);
  console.log(`leash ${leash.toBase58()}: daily ${lamportsToSol(state.dailyLimit)}, per-tx ${perTx}, spent ${lamportsToSol(state.spentToday)}`);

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
