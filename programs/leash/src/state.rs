use anchor_lang::prelude::*;

use crate::{constants::*, error::LeashError};

// PDA [LEASH_SEED, owner, agent]. Holds the rules and the agent's SOL.
#[account]
#[derive(InitSpace)]
pub struct Leash {
    pub owner: Pubkey,
    pub agent: Pubkey,        // sole signer of agent_pay
    pub daily_limit: u64,     // lamports per 24h window
    pub per_tx_limit: u64,    // lamports
    pub spent_today: u64,     // lamports spent in the current window
    pub window_start: i64,    // unix seconds
    pub paused: bool,
    #[max_len(10)]
    pub allowlist: Vec<Pubkey>,
    pub bump: u8,
}

pub fn validate_rules(daily_limit: u64, per_tx_limit: u64, allowlist: &[Pubkey]) -> Result<()> {
    require!(allowlist.len() <= MAX_ALLOWLIST as usize, LeashError::AllowlistTooLong);
    require!(per_tx_limit <= daily_limit, LeashError::InvalidLimits);
    Ok(())
}

// Lamports above the rent-exempt minimum.
pub fn spendable_lamports(account: &AccountInfo) -> Result<u64> {
    let rent_min = Rent::get()?.minimum_balance(account.data_len());
    account
        .lamports()
        .checked_sub(rent_min)
        .ok_or(error!(LeashError::InsufficientFunds))
}

#[event]
pub struct PaymentMade {
    pub leash: Pubkey,
    pub agent: Pubkey,
    pub recipient: Pubkey,
    pub amount: u64,
    pub spent_today: u64,
    pub timestamp: i64,
}
