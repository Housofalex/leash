// Devnet smoke test for the OWNER actions, using the same Anchor calls as the dashboard.
// The owner here is your Solana CLI wallet (instead of Phantom).
// Run from the app folder:  npm run smoke:owner
// It never prints any secret key: it only reads the keypair file to sign.
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { findLeashAddress, friendlyError, lamportsToSol, RPC_URL, solToLamports, walletProgram } from "../src/lib/leash";

function loadKeypair(path: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
}

async function main() {
  const ownerPath = process.env.OWNER_KEYPAIR ?? `${homedir()}/.config/solana/id.json`;
  const agentPath = process.env.AGENT_KEYPAIR_PATH ?? `${homedir()}/.config/leash/agent-keypair.json`;
  const owner = loadKeypair(ownerPath);
  const agent = loadKeypair(agentPath).publicKey; // we only need the agent's PUBLIC key here

  const connection = new Connection(RPC_URL, "confirmed");
  const program = walletProgram(new AnchorProvider(connection, new Wallet(owner), { commitment: "confirmed" }));
  const leash = findLeashAddress(owner.publicKey, agent);
  // Two demo recipients for the allowlist (fresh random addresses).
  const shop = process.env.RECIPIENT ? new PublicKey(process.env.RECIPIENT) : Keypair.generate().publicKey;

  console.log("owner:", owner.publicKey.toBase58());
  console.log("agent:", agent.toBase58());
  console.log("leash:", leash.toBase58());

  const step = async (name: string, send: () => Promise<string>) => {
    try {
      const sig = await send();
      console.log(`✓ ${name}: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
    } catch (err) {
      console.log(`✕ ${name}: ${friendlyError(err)}`);
      throw err;
    }
  };

  const exists = await connection.getAccountInfo(leash);
  if (!exists) {
    await step("create_leash", () =>
      program.methods.createLeash(agent, solToLamports("0.05"), solToLamports("0.02"), [shop])
        .accountsPartial({ owner: owner.publicKey, leash, systemProgram: SystemProgram.programId }).rpc());
  } else {
    console.log("(leash already exists, skipping create)");
  }
  await step("deposit 0.1", () =>
    program.methods.deposit(solToLamports("0.1"))
      .accountsPartial({ owner: owner.publicKey, leash, systemProgram: SystemProgram.programId }).rpc());
  await step("update_rules", () =>
    program.methods.updateRules(solToLamports("0.05"), solToLamports("0.02"), [shop])
      .accountsPartial({ owner: owner.publicKey, leash }).rpc());
  await step("set_paused(true)", () =>
    program.methods.setPaused(true).accountsPartial({ owner: owner.publicKey, leash }).rpc());
  await step("set_paused(false)", () =>
    program.methods.setPaused(false).accountsPartial({ owner: owner.publicKey, leash }).rpc());
  await step("withdraw 0.01", () =>
    program.methods.withdraw(solToLamports("0.01")).accountsPartial({ owner: owner.publicKey, leash }).rpc());

  // This one SHOULD fail: per-tx limit bigger than the daily limit.
  try {
    await program.methods.updateRules(solToLamports("0.01"), solToLamports("0.02"), [shop])
      .accountsPartial({ owner: owner.publicKey, leash }).rpc();
    console.log("✕ bad rules were accepted (unexpected!)");
  } catch (err) {
    console.log(`✓ bad rules refused as expected -> ${friendlyError(err)}`);
  }

  const state = await program.account.leash.fetch(leash);
  console.log("state:", {
    dailyLimit: lamportsToSol(state.dailyLimit), perTxLimit: lamportsToSol(state.perTxLimit),
    spentToday: lamportsToSol(state.spentToday), paused: state.paused,
    allowlist: state.allowlist.map((a) => a.toBase58()),
    balance: lamportsToSol(await connection.getBalance(leash)),
  });
}

main().catch(() => process.exit(1));
