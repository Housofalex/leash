// Tests for the Leash program. They run the real compiled program (target/deploy/leash.so)
// inside LiteSVM, a fast fake Solana blockchain that lives in memory.
// Run with: anchor build && cargo test

use {
    anchor_lang::{
        error::ERROR_CODE_OFFSET,
        prelude::{Clock, Pubkey},
        solana_program::{instruction::Instruction, system_program},
        AccountDeserialize, InstructionData, ToAccountMetas,
    },
    leash::{error::LeashError, state::Leash, DAY_SECONDS, LEASH_SEED},
    litesvm::LiteSVM,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

const SOL: u64 = 1_000_000_000; // 1 SOL = 1 billion lamports
const DAILY: u64 = SOL; // daily limit used in most tests: 1 SOL
const PER_TX: u64 = 4 * SOL / 10; // per-payment limit: 0.4 SOL

// Everything a test needs: the fake chain, the people, and the leash address.
struct Env {
    svm: LiteSVM,
    owner: Keypair,
    agent: Keypair,
    recipient: Pubkey, // an allowlisted address
    leash: Pubkey,
}

// ---------- helpers that build and send instructions ----------

fn leash_pda(owner: &Pubkey, agent: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[LEASH_SEED, owner.as_ref(), agent.as_ref()], &leash::id()).0
}

// Sends one instruction. The first signer pays the fee. Returns the error text on failure.
fn send(svm: &mut LiteSVM, ix: Instruction, signers: &[&Keypair]) -> Result<Vec<String>, String> {
    svm.expire_blockhash(); // new blockhash, so identical transactions are not seen as duplicates
    let blockhash = svm.latest_blockhash();
    let msg = Message::new_with_blockhash(&[ix], Some(&signers[0].pubkey()), &blockhash);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    svm.send_transaction(tx)
        .map(|meta| meta.logs)
        .map_err(|e| format!("{:?}", e.err))
}

// Checks that a transaction failed with exactly this Leash error.
fn assert_leash_err(res: Result<Vec<String>, String>, expected: LeashError) {
    let code = ERROR_CODE_OFFSET + expected as u32;
    let err = res.expect_err("transaction should have failed");
    assert!(err.contains(&format!("Custom({code})")), "expected error {code}, got {err}");
}

fn create_ix(owner: &Pubkey, agent: &Pubkey, daily: u64, per_tx: u64, allow: Vec<Pubkey>) -> Instruction {
    Instruction::new_with_bytes(
        leash::id(),
        &leash::instruction::CreateLeash { agent: *agent, daily_limit: daily, per_tx_limit: per_tx, allowlist: allow }.data(),
        leash::accounts::CreateLeash { owner: *owner, leash: leash_pda(owner, agent), system_program: system_program::ID }
            .to_account_metas(None),
    )
}

fn deposit_ix(owner: &Pubkey, leash: &Pubkey, amount: u64) -> Instruction {
    Instruction::new_with_bytes(
        leash::id(),
        &leash::instruction::Deposit { amount }.data(),
        leash::accounts::Deposit { owner: *owner, leash: *leash, system_program: system_program::ID }.to_account_metas(None),
    )
}

fn pay_ix(agent: &Pubkey, leash: &Pubkey, recipient: &Pubkey, amount: u64) -> Instruction {
    Instruction::new_with_bytes(
        leash::id(),
        &leash::instruction::AgentPay { amount }.data(),
        leash::accounts::AgentPay { leash: *leash, agent: *agent, recipient: *recipient }.to_account_metas(None),
    )
}

fn update_ix(signer: &Pubkey, leash: &Pubkey, daily: u64, per_tx: u64, allow: Vec<Pubkey>) -> Instruction {
    Instruction::new_with_bytes(
        leash::id(),
        &leash::instruction::UpdateRules { daily_limit: daily, per_tx_limit: per_tx, allowlist: allow }.data(),
        leash::accounts::OwnerOnly { owner: *signer, leash: *leash }.to_account_metas(None),
    )
}

fn pause_ix(signer: &Pubkey, leash: &Pubkey, paused: bool) -> Instruction {
    Instruction::new_with_bytes(
        leash::id(),
        &leash::instruction::SetPaused { paused }.data(),
        leash::accounts::OwnerOnly { owner: *signer, leash: *leash }.to_account_metas(None),
    )
}

fn withdraw_ix(signer: &Pubkey, leash: &Pubkey, amount: u64) -> Instruction {
    Instruction::new_with_bytes(
        leash::id(),
        &leash::instruction::Withdraw { amount }.data(),
        leash::accounts::Withdraw { owner: *signer, leash: *leash }.to_account_metas(None),
    )
}

fn close_ix(signer: &Pubkey, leash: &Pubkey) -> Instruction {
    Instruction::new_with_bytes(
        leash::id(),
        &leash::instruction::CloseLeash {}.data(),
        leash::accounts::CloseLeash { owner: *signer, leash: *leash }.to_account_metas(None),
    )
}

// Reads and decodes the Leash account data.
fn read_leash(env: &Env) -> Leash {
    let acc = env.svm.get_account(&env.leash).unwrap();
    Leash::try_deserialize(&mut acc.data.as_slice()).unwrap()
}

fn balance(env: &Env, key: &Pubkey) -> u64 {
    env.svm.get_balance(key).unwrap_or(0)
}

// Moves the fake chain's clock forward by `seconds`.
fn advance_time(svm: &mut LiteSVM, seconds: i64) {
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp += seconds;
    svm.set_sysvar(&clock);
}

// Standard starting point: leash created (1 SOL/day, 0.4 SOL/tx, 1 allowed recipient)
// and funded with 5 SOL.
fn setup() -> Env {
    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/leash.so"));
    svm.add_program(leash::id(), bytes).unwrap();

    let owner = Keypair::new();
    let agent = Keypair::new();
    let recipient = Keypair::new().pubkey();
    svm.airdrop(&owner.pubkey(), 100 * SOL).unwrap();
    svm.airdrop(&agent.pubkey(), SOL).unwrap(); // agent pays its own tx fees
    svm.airdrop(&recipient, SOL).unwrap(); // existing account, so small payments are fine

    let leash = leash_pda(&owner.pubkey(), &agent.pubkey());
    send(&mut svm, create_ix(&owner.pubkey(), &agent.pubkey(), DAILY, PER_TX, vec![recipient]), &[&owner]).unwrap();
    send(&mut svm, deposit_ix(&owner.pubkey(), &leash, 5 * SOL), &[&owner]).unwrap();

    Env { svm, owner, agent, recipient, leash }
}

// ---------- happy path ----------

#[test]
fn happy_path_full_lifecycle() {
    let mut env = setup();
    let s = read_leash(&env);
    assert_eq!(s.owner, env.owner.pubkey());
    assert_eq!(s.agent, env.agent.pubkey());
    assert_eq!((s.daily_limit, s.per_tx_limit, s.spent_today, s.paused), (DAILY, PER_TX, 0, false));
    assert_eq!(s.allowlist, vec![env.recipient]);

    // Agent pays 0.3 SOL to the allowlisted recipient.
    let before = balance(&env, &env.recipient);
    let ix = pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, 3 * SOL / 10);
    let logs = send(&mut env.svm, ix, &[&env.agent]).unwrap();
    assert_eq!(balance(&env, &env.recipient), before + 3 * SOL / 10);
    assert_eq!(read_leash(&env).spent_today, 3 * SOL / 10);
    // The PaymentMade event shows up in the logs as "Program data: ...".
    assert!(logs.iter().any(|l| l.starts_with("Program data:")), "no event emitted");

    // Owner can update rules and pause/unpause.
    let other = Keypair::new().pubkey();
    send(&mut env.svm, update_ix(&env.owner.pubkey(), &env.leash, 2 * SOL, SOL, vec![env.recipient, other]), &[&env.owner]).unwrap();
    let s = read_leash(&env);
    assert_eq!((s.daily_limit, s.per_tx_limit, s.allowlist.len()), (2 * SOL, SOL, 2));
    send(&mut env.svm, pause_ix(&env.owner.pubkey(), &env.leash, true), &[&env.owner]).unwrap();
    assert!(read_leash(&env).paused);
    send(&mut env.svm, pause_ix(&env.owner.pubkey(), &env.leash, false), &[&env.owner]).unwrap();
    assert!(!read_leash(&env).paused);

    // Owner withdraws 1 SOL.
    let leash_before = balance(&env, &env.leash);
    send(&mut env.svm, withdraw_ix(&env.owner.pubkey(), &env.leash, SOL), &[&env.owner]).unwrap();
    assert_eq!(balance(&env, &env.leash), leash_before - SOL);

    // Owner closes the leash: all remaining SOL goes back, the account is gone.
    let leash_left = balance(&env, &env.leash);
    let owner_before = balance(&env, &env.owner.pubkey());
    send(&mut env.svm, close_ix(&env.owner.pubkey(), &env.leash), &[&env.owner]).unwrap();
    assert_eq!(balance(&env, &env.leash), 0);
    // owner gets everything back, minus the 5000-lamport tx fee
    assert_eq!(balance(&env, &env.owner.pubkey()), owner_before + leash_left - 5000);
}

// ---------- agent_pay failure cases ----------

#[test]
fn pay_fails_when_paused() {
    let mut env = setup();
    send(&mut env.svm, pause_ix(&env.owner.pubkey(), &env.leash, true), &[&env.owner]).unwrap();
    let res = send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, 1000), &[&env.agent]);
    assert_leash_err(res, LeashError::Paused);
}

#[test]
fn pay_fails_recipient_not_allowed() {
    let mut env = setup();
    let stranger = Keypair::new().pubkey();
    env.svm.airdrop(&stranger, SOL).unwrap();
    let res = send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &stranger, 1000), &[&env.agent]);
    assert_leash_err(res, LeashError::RecipientNotAllowed);
}

#[test]
fn pay_fails_over_tx_limit() {
    let mut env = setup();
    let res = send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, PER_TX + 1), &[&env.agent]);
    assert_leash_err(res, LeashError::OverTxLimit);
    // Exactly the limit is fine.
    send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, PER_TX), &[&env.agent]).unwrap();
}

#[test]
fn pay_fails_over_daily_limit() {
    let mut env = setup();
    // 0.4 + 0.4 = 0.8 SOL: OK. Another 0.4 would make 1.2 > 1 SOL daily limit.
    send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, PER_TX), &[&env.agent]).unwrap();
    send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, PER_TX), &[&env.agent]).unwrap();
    let res = send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, PER_TX), &[&env.agent]);
    assert_leash_err(res, LeashError::OverDailyLimit);
    // Exactly reaching the limit (0.2 more) is fine.
    send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, DAILY - 2 * PER_TX), &[&env.agent]).unwrap();
    assert_eq!(read_leash(&env).spent_today, DAILY);
}

#[test]
fn pay_and_withdraw_never_go_below_rent() {
    let mut env = setup();
    // Empty the leash down to exactly the rent minimum (5 SOL deposited is all spendable).
    send(&mut env.svm, withdraw_ix(&env.owner.pubkey(), &env.leash, 5 * SOL), &[&env.owner]).unwrap();
    let rent_min = env.svm.minimum_balance_for_rent_exemption(env.svm.get_account(&env.leash).unwrap().data.len());
    assert_eq!(balance(&env, &env.leash), rent_min);

    // Now nothing is spendable: both agent_pay and withdraw must fail.
    let res = send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, 1), &[&env.agent]);
    assert_leash_err(res, LeashError::InsufficientFunds);
    let res = send(&mut env.svm, withdraw_ix(&env.owner.pubkey(), &env.leash, 1), &[&env.owner]);
    assert_leash_err(res, LeashError::InsufficientFunds);
}

#[test]
fn pay_fails_if_signer_is_not_the_agent() {
    let mut env = setup();
    let hacker = Keypair::new();
    env.svm.airdrop(&hacker.pubkey(), SOL).unwrap();
    let res = send(&mut env.svm, pay_ix(&hacker.pubkey(), &env.leash, &env.recipient, 1000), &[&hacker]);
    assert_leash_err(res, LeashError::Unauthorized);
    // Even the owner cannot use agent_pay.
    let res = send(&mut env.svm, pay_ix(&env.owner.pubkey(), &env.leash, &env.recipient, 1000), &[&env.owner]);
    assert_leash_err(res, LeashError::Unauthorized);
}

// ---------- rule validation ----------

#[test]
fn create_and_update_reject_bad_rules() {
    let mut env = setup();
    let eleven: Vec<Pubkey> = (0..11).map(|_| Keypair::new().pubkey()).collect();
    let ten: Vec<Pubkey> = eleven[..10].to_vec();
    let agent2 = Keypair::new().pubkey();
    let owner = env.owner.pubkey();

    // create_leash
    let res = send(&mut env.svm, create_ix(&owner, &agent2, DAILY, PER_TX, eleven.clone()), &[&env.owner]);
    assert_leash_err(res, LeashError::AllowlistTooLong);
    let res = send(&mut env.svm, create_ix(&owner, &agent2, DAILY, DAILY + 1, vec![]), &[&env.owner]);
    assert_leash_err(res, LeashError::InvalidLimits);
    // 10 addresses is the maximum and is allowed.
    send(&mut env.svm, create_ix(&owner, &agent2, DAILY, PER_TX, ten.clone()), &[&env.owner]).unwrap();

    // update_rules
    let res = send(&mut env.svm, update_ix(&owner, &env.leash, DAILY, PER_TX, eleven), &[&env.owner]);
    assert_leash_err(res, LeashError::AllowlistTooLong);
    let res = send(&mut env.svm, update_ix(&owner, &env.leash, DAILY, DAILY + 1, vec![]), &[&env.owner]);
    assert_leash_err(res, LeashError::InvalidLimits);
    send(&mut env.svm, update_ix(&owner, &env.leash, DAILY, PER_TX, ten), &[&env.owner]).unwrap();
    assert_eq!(read_leash(&env).allowlist.len(), 10);
}

// ---------- permissions ----------

#[test]
fn only_owner_can_change_rules() {
    let mut env = setup();
    let hacker = Keypair::new();
    env.svm.airdrop(&hacker.pubkey(), SOL).unwrap();
    let evil_list = vec![hacker.pubkey()];

    // Neither a stranger nor the agent can change rules, pause, deposit, withdraw or close.
    for bad in [&hacker, &env.agent] {
        let k = bad.pubkey();
        let res = send(&mut env.svm, update_ix(&k, &env.leash, 100 * SOL, 100 * SOL, evil_list.clone()), &[bad]);
        assert_leash_err(res, LeashError::Unauthorized);
        let res = send(&mut env.svm, pause_ix(&k, &env.leash, true), &[bad]);
        assert_leash_err(res, LeashError::Unauthorized);
        let res = send(&mut env.svm, deposit_ix(&k, &env.leash, 1000), &[bad]);
        assert_leash_err(res, LeashError::Unauthorized);
        let res = send(&mut env.svm, close_ix(&k, &env.leash), &[bad]);
        assert_leash_err(res, LeashError::Unauthorized);
    }
    // Rules are unchanged.
    let s = read_leash(&env);
    assert_eq!((s.daily_limit, s.per_tx_limit, s.paused), (DAILY, PER_TX, false));
    assert_eq!(s.allowlist, vec![env.recipient]);
}

#[test]
fn agent_cannot_withdraw() {
    let mut env = setup();
    let before = balance(&env, &env.leash);
    let res = send(&mut env.svm, withdraw_ix(&env.agent.pubkey(), &env.leash, SOL), &[&env.agent]);
    assert_leash_err(res, LeashError::Unauthorized);
    assert_eq!(balance(&env, &env.leash), before);
}

// ---------- 24h window ----------

#[test]
fn daily_limit_resets_after_24h() {
    let mut env = setup();
    let start = read_leash(&env).window_start;

    // Spend 0.8 SOL; 0.4 more is over the daily limit.
    for _ in 0..2 {
        send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, PER_TX), &[&env.agent]).unwrap();
    }
    let res = send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, PER_TX), &[&env.agent]);
    assert_leash_err(res, LeashError::OverDailyLimit);

    // One second before 24h: still blocked.
    advance_time(&mut env.svm, DAY_SECONDS - 1);
    let res = send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, PER_TX), &[&env.agent]);
    assert_leash_err(res, LeashError::OverDailyLimit);

    // Exactly 24h: the window resets and the payment goes through.
    advance_time(&mut env.svm, 1);
    send(&mut env.svm, pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, PER_TX), &[&env.agent]).unwrap();
    let s = read_leash(&env);
    assert_eq!(s.spent_today, PER_TX);
    assert_eq!(s.window_start, start + DAY_SECONDS);
}
