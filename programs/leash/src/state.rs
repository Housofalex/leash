use anchor_lang::prelude::*;

use crate::{constants::*, error::LeashError};

// The Leash account: the agent's wallet + its rules. It also holds the SOL itself.
#[account]
#[derive(InitSpace)]
pub struct Leash {
    pub owner: Pubkey,        // the human who controls the rules and the money
    pub agent: Pubkey,        // the AI agent's key: the only one who can call agent_pay
    pub daily_limit: u64,     // max lamports the agent can spend per 24h window
    pub per_tx_limit: u64,    // max lamports per single payment
    pub spent_today: u64,     // lamports spent in the current 24h window
    pub window_start: i64,    // when the current 24h window began (unix seconds)
    pub paused: bool,         // owner's emergency stop switch
    #[max_len(10)]
    pub allowlist: Vec<Pubkey>, // the only addresses the agent may pay
    pub bump: u8,             // helper number needed to re-derive this PDA address
}

// Checks shared by create_leash and update_rules.
pub fn validate_rules(daily_limit: u64, per_tx_limit: u64, allowlist: &[Pubkey]) -> Result<()> {
    require!(allowlist.len() <= MAX_ALLOWLIST as usize, LeashError::AllowlistTooLong);
    require!(per_tx_limit <= daily_limit, LeashError::InvalidLimits);
    Ok(())
}

// How many lamports can leave the account without dropping below the rent minimum.
pub fn spendable_lamports(account: &AccountInfo) -> Result<u64> {
    let rent_min = Rent::get()?.minimum_balance(account.data_len());
    account
        .lamports()
        .checked_sub(rent_min)
        .ok_or(error!(LeashError::InsufficientFunds))
}

// Event sent to the logs every time the agent pays someone.
#[event]
pub struct PaymentMade {
    pub leash: Pubkey,
    pub agent: Pubkey,
    pub recipient: Pubkey,
    pub amount: u64,
    pub spent_today: u64,
    pub timestamp: i64,
}
