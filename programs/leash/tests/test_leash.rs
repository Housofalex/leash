// Integration tests: load target/deploy/leash.so into LiteSVM.
// Run with: anchor build && cargo test

use {
    anchor_lang::{
        error::ERROR_CODE_OFFSET,
        prelude::{Clock, Pubkey},
        solana_program::{instruction::Instruction, system_program},
        AccountDeserialize, Discriminator, InstructionData, Space, ToAccountMetas,
    },
    leash::{error::LeashError, state::Leash, DAY_SECONDS, HOUR_SECONDS, LEASH_SEED},
    solana_account::Account,
    litesvm::LiteSVM,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

const SOL: u64 = 1_000_000_000;
const DAILY: u64 = SOL;
const PER_TX: u64 = 4 * SOL / 10;

struct Env {
    svm: LiteSVM,
    owner: Keypair,
    agent: Keypair,
    recipient: Pubkey, // allowlisted
    leash: Pubkey,
}

// ---------- helpers ----------

fn leash_pda(owner: &Pubkey, agent: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[LEASH_SEED, owner.as_ref(), agent.as_ref()], &leash::id()).0
}

// The first signer pays the fee. Returns the error text on failure.
fn send(svm: &mut LiteSVM, ix: Instruction, signers: &[&Keypair]) -> Result<Vec<String>, String> {
    svm.expire_blockhash(); // otherwise identical transactions are rejected as duplicates
    let blockhash = svm.latest_blockhash();
    let msg = Message::new_with_blockhash(&[ix], Some(&signers[0].pubkey()), &blockhash);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    svm.send_transaction(tx)
        .map(|meta| meta.logs)
        .map_err(|e| format!("{:?}", e.err))
}

// Asserts the transaction failed with exactly this Leash error.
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

fn upgrade_ix(signer: &Pubkey, leash: &Pubkey) -> Instruction {
    Instruction::new_with_bytes(
        leash::id(),
        &leash::instruction::UpgradeLeash {}.data(),
        leash::accounts::UpgradeLeash { owner: *signer, leash: *leash, system_program: system_program::ID }
            .to_account_metas(None),
    )
}

fn now(svm: &LiteSVM) -> i64 {
    svm.get_sysvar::<Clock>().unix_timestamp
}

fn set_time(svm: &mut LiteSVM, unix: i64) {
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp = unix;
    svm.set_sysvar(&clock);
}

fn pay(env: &mut Env, amount: u64) -> Result<Vec<String>, String> {
    let ix = pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, amount);
    send(&mut env.svm, ix, &[&env.agent])
}

fn read_leash(env: &Env) -> Leash {
    let acc = env.svm.get_account(&env.leash).unwrap();
    Leash::try_deserialize(&mut acc.data.as_slice()).unwrap()
}

fn balance(env: &Env, key: &Pubkey) -> u64 {
    env.svm.get_balance(key).unwrap_or(0)
}

fn advance_time(svm: &mut LiteSVM, seconds: i64) {
    let mut clock: Clock = svm.get_sysvar();
    clock.unix_timestamp += seconds;
    svm.set_sysvar(&clock);
}

// Leash with 1 SOL/day, 0.4 SOL/tx and one allowlisted recipient, funded with 5 SOL.
fn setup() -> Env {
    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/leash.so"));
    svm.add_program(leash::id(), bytes).unwrap();

    let owner = Keypair::new();
    let agent = Keypair::new();
    let recipient = Keypair::new().pubkey();
    svm.airdrop(&owner.pubkey(), 100 * SOL).unwrap();
    svm.airdrop(&agent.pubkey(), SOL).unwrap(); // agent pays its own tx fees
    svm.airdrop(&recipient, SOL).unwrap(); // pre-funded so it is already rent-exempt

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

    let before = balance(&env, &env.recipient);
    let ix = pay_ix(&env.agent.pubkey(), &env.leash, &env.recipient, 3 * SOL / 10);
    let logs = send(&mut env.svm, ix, &[&env.agent]).unwrap();
    assert_eq!(balance(&env, &env.recipient), before + 3 * SOL / 10);
    assert_eq!(read_leash(&env).spent_today, 3 * SOL / 10);
    // PaymentMade is logged as "Program data: ...".
    assert!(logs.iter().any(|l| l.starts_with("Program data:")), "no event emitted");

    let other = Keypair::new().pubkey();
    send(&mut env.svm, update_ix(&env.owner.pubkey(), &env.leash, 2 * SOL, SOL, vec![env.recipient, other]), &[&env.owner]).unwrap();
    let s = read_leash(&env);
    assert_eq!((s.daily_limit, s.per_tx_limit, s.allowlist.len()), (2 * SOL, SOL, 2));
    send(&mut env.svm, pause_ix(&env.owner.pubkey(), &env.leash, true), &[&env.owner]).unwrap();
    assert!(read_leash(&env).paused);
    send(&mut env.svm, pause_ix(&env.owner.pubkey(), &env.leash, false), &[&env.owner]).unwrap();
    assert!(!read_leash(&env).paused);

    let leash_before = balance(&env, &env.leash);
    send(&mut env.svm, withdraw_ix(&env.owner.pubkey(), &env.leash, SOL), &[&env.owner]).unwrap();
    assert_eq!(balance(&env, &env.leash), leash_before - SOL);

    // Closing returns all remaining lamports and deletes the account.
    let leash_left = balance(&env, &env.leash);
    let owner_before = balance(&env, &env.owner.pubkey());
    send(&mut env.svm, close_ix(&env.owner.pubkey(), &env.leash), &[&env.owner]).unwrap();
    assert_eq!(balance(&env, &env.leash), 0);
    // Owner receives it all, minus the 5000-lamport transaction fee.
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
fn rolling_limit_blocks_burst_around_old_reset_time() {
    // The previous fixed window reset 24h after it started. An agent could spend the whole
    // limit just before that moment and again just after it. The rolling limit must refuse.
    let mut env = setup();
    let start = read_leash(&env).window_start;
    set_time(&mut env.svm, start + DAY_SECONDS - 1);
    pay(&mut env, PER_TX).unwrap();
    pay(&mut env, PER_TX).unwrap();
    pay(&mut env, DAILY - 2 * PER_TX).unwrap(); // daily limit fully used at 23:59:59

    set_time(&mut env.svm, start + DAY_SECONDS + 1); // two seconds later: old window would reset here
    assert_leash_err(pay(&mut env, PER_TX), LeashError::OverDailyLimit);
    assert_leash_err(pay(&mut env, 1), LeashError::OverDailyLimit);
}

#[test]
fn rolling_limit_frees_spend_only_after_24h() {
    let mut env = setup();
    // Payment at the very end of an hour: the strictest case for hourly slots.
    let t = (now(&env.svm).div_euclid(HOUR_SECONDS) + 3) * HOUR_SECONDS + HOUR_SECONDS - 1;
    set_time(&mut env.svm, t);
    pay(&mut env, PER_TX).unwrap();
    pay(&mut env, PER_TX).unwrap();
    pay(&mut env, DAILY - 2 * PER_TX).unwrap();

    for offset in [1, HOUR_SECONDS, 12 * HOUR_SECONDS, DAY_SECONDS - 1, DAY_SECONDS] {
        set_time(&mut env.svm, t + offset);
        assert_leash_err(pay(&mut env, 1), LeashError::OverDailyLimit);
    }
    // Hourly slots free the spend at the next full hour after 24h (here: 24h + 1s).
    set_time(&mut env.svm, t + DAY_SECONDS + 1);
    pay(&mut env, PER_TX).unwrap();
}

#[test]
fn rolling_limit_counts_payments_individually() {
    let mut env = setup();
    let t0 = (now(&env.svm).div_euclid(HOUR_SECONDS) + 1) * HOUR_SECONDS;
    set_time(&mut env.svm, t0);
    pay(&mut env, PER_TX).unwrap(); // 0.4 at 0h
    set_time(&mut env.svm, t0 + 12 * HOUR_SECONDS);
    pay(&mut env, PER_TX).unwrap(); // 0.4 at 12h
    set_time(&mut env.svm, t0 + 20 * HOUR_SECONDS);
    pay(&mut env, DAILY - 2 * PER_TX).unwrap(); // 0.2 at 20h: 1.0 in the last 24h

    // After the first payment left the window, exactly its 0.4 is available again.
    set_time(&mut env.svm, t0 + 25 * HOUR_SECONDS);
    assert_leash_err(pay(&mut env, PER_TX + 1), LeashError::OverTxLimit);
    pay(&mut env, PER_TX).unwrap();
    assert_leash_err(pay(&mut env, 1), LeashError::OverDailyLimit);
    assert_eq!(read_leash(&env).spent_today, DAILY);
}

#[test]
fn rolling_limit_holds_in_every_24h_period_random_schedule() {
    let mut env = setup();
    send(&mut env.svm, deposit_ix(&env.owner.pubkey(), &env.leash, 40 * SOL), &[&env.owner]).unwrap();
    let mut seed: u64 = 0x5eed_1ea5;
    let mut next = |m: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % m
    };
    let mut accepted: Vec<(i64, u64)> = Vec::new();
    let (mut blocked, mut total) = (0, 0u64);
    for _ in 0..400 {
        let dt = next(3 * HOUR_SECONDS as u64) as i64;
        let current = now(&env.svm);
        set_time(&mut env.svm, current + dt);
        let amount = SOL / 100 + next(PER_TX - SOL / 100);
        match pay(&mut env, amount) {
            Ok(_) => {
                let t = now(&env.svm);
                accepted.push((t, amount));
                total += amount;
                // Every 24h period that ends now (and so every 24h period at all, since this
                // check runs at each payment) stays within the daily limit.
                let window: u64 = accepted.iter().filter(|(ts, _)| *ts > t - DAY_SECONDS).map(|(_, a)| a).sum();
                assert!(window <= DAILY, "spent {window} in 24h at t={t}");
                let inclusive: u64 = accepted.iter().filter(|(ts, _)| *ts >= t - DAY_SECONDS).map(|(_, a)| a).sum();
                assert!(inclusive <= DAILY, "spent {inclusive} in a closed 24h period at t={t}");
            }
            Err(e) => {
                assert!(e.contains(&format!("Custom({})", ERROR_CODE_OFFSET + LeashError::OverDailyLimit as u32)), "{e}");
                blocked += 1;
            }
        }
    }
    // The schedule really pushed against the limit, and spending continued across many days.
    assert!(blocked > 20, "only {blocked} payments were blocked");
    assert!(total > 10 * DAILY, "only {total} lamports spent in total");
}

// ---------- upgrading leashes created with the previous layout ----------

const LEGACY_LEN: usize = 8 + 32 + 32 + 8 + 8 + 8 + 8 + 1 + (4 + 32 * 10) + 1;

// Writes a leash account in the previous layout (no rolling-limit slots).
fn put_legacy_leash(env: &mut Env, allow: &[Pubkey], spent: u64, window_start: i64) {
    let bump = Pubkey::find_program_address(
        &[LEASH_SEED, env.owner.pubkey().as_ref(), env.agent.pubkey().as_ref()], &leash::id()).1;
    let mut data = Leash::DISCRIMINATOR.to_vec();
    data.extend_from_slice(env.owner.pubkey().as_ref());
    data.extend_from_slice(env.agent.pubkey().as_ref());
    data.extend_from_slice(&DAILY.to_le_bytes());
    data.extend_from_slice(&PER_TX.to_le_bytes());
    data.extend_from_slice(&spent.to_le_bytes());
    data.extend_from_slice(&window_start.to_le_bytes());
    data.push(0);
    data.extend_from_slice(&(allow.len() as u32).to_le_bytes());
    for k in allow {
        data.extend_from_slice(k.as_ref());
    }
    data.push(bump);
    data.resize(LEGACY_LEN, 0);
    let lamports = env.svm.minimum_balance_for_rent_exemption(LEGACY_LEN) + 3 * SOL;
    env.svm
        .set_account(env.leash, Account { lamports, data, owner: leash::id(), executable: false, rent_epoch: 0 })
        .unwrap();
}

#[test]
fn legacy_leash_must_be_upgraded_and_keeps_its_spend() {
    let mut env = setup();
    let t = now(&env.svm);
    let recipient = env.recipient;
    put_legacy_leash(&mut env, &[recipient], 8 * SOL / 10, t - HOUR_SECONDS);

    // Old layout: the agent cannot pay until the owner upgrades.
    assert_leash_err(pay(&mut env, SOL / 10), LeashError::LeashNeedsUpgrade);

    // Only the owner can upgrade.
    let res = send(&mut env.svm, upgrade_ix(&env.agent.pubkey(), &env.leash), &[&env.agent]);
    assert_leash_err(res, LeashError::Unauthorized);

    let spendable_before = balance(&env, &env.leash) - env.svm.minimum_balance_for_rent_exemption(LEGACY_LEN);
    send(&mut env.svm, upgrade_ix(&env.owner.pubkey(), &env.leash), &[&env.owner]).unwrap();
    let acc = env.svm.get_account(&env.leash).unwrap();
    assert_eq!(acc.data.len(), 8 + Leash::INIT_SPACE);
    let spendable_after = acc.lamports - env.svm.minimum_balance_for_rent_exemption(acc.data.len());
    assert_eq!(spendable_before, spendable_after, "the owner pays the extra rent");

    let s = read_leash(&env);
    assert_eq!((s.daily_limit, s.per_tx_limit, s.allowlist.clone()), (DAILY, PER_TX, vec![env.recipient]));
    // 0.8 already spent in the old window is carried over: no burst through the upgrade.
    assert_leash_err(pay(&mut env, PER_TX), LeashError::OverDailyLimit);
    pay(&mut env, DAILY - 8 * SOL / 10).unwrap();

    let res = send(&mut env.svm, upgrade_ix(&env.owner.pubkey(), &env.leash), &[&env.owner]);
    assert_leash_err(res, LeashError::AlreadyUpgraded);
}

#[test]
fn legacy_leash_with_full_allowlist_can_be_upgraded_and_closed() {
    let mut env = setup();
    let mut allow = vec![env.recipient];
    allow.extend((0..9).map(|_| Keypair::new().pubkey()));
    let long_ago = now(&env.svm) - 2 * DAY_SECONDS;
    put_legacy_leash(&mut env, &allow, 0, long_ago);

    send(&mut env.svm, upgrade_ix(&env.owner.pubkey(), &env.leash), &[&env.owner]).unwrap();
    assert_eq!(read_leash(&env).allowlist, allow);
    pay(&mut env, PER_TX).unwrap();
    let before = balance(&env, &env.owner.pubkey());
    send(&mut env.svm, close_ix(&env.owner.pubkey(), &env.leash), &[&env.owner]).unwrap();
    assert!(env.svm.get_account(&env.leash).map_or(true, |a| a.lamports == 0));
    assert!(balance(&env, &env.owner.pubkey()) > before);
}