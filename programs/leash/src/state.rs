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
    // Rolling 24h limit. Lamports spent per clock hour in a ring buffer (index = hour % 25)
    // covering the current hour and the 24 before it. Appended last so accounts created with
    // the previous layout can be resized in place by `upgrade_leash`.
    pub hourly_spent: [u64; WINDOW_HOURS],
    pub last_hour: i64, // hour index (unix seconds / 3600) of the latest update
}

pub fn hour_of(unix_seconds: i64) -> i64 {
    unix_seconds.div_euclid(HOUR_SECONDS)
}

impl Leash {
    /// Clears slots that fell out of the window when moving forward to `hour`.
    /// Afterwards the slots cover hours `hour - 24 ..= hour`, i.e. at least the last 24 hours.
    pub fn roll_to(&mut self, hour: i64) {
        if hour <= self.last_hour {
            return; // the clock did not advance (or went back): keep everything, which is conservative
        }
        if hour - self.last_hour >= WINDOW_HOURS as i64 {
            self.hourly_spent = [0; WINDOW_HOURS];
        } else {
            for h in (self.last_hour + 1)..=hour {
                self.hourly_spent[h.rem_euclid(WINDOW_HOURS as i64) as usize] = 0;
            }
        }
        self.last_hour = hour;
    }

    /// Lamports spent in the hours still inside the window.
    pub fn rolling_spent(&self) -> Result<u64> {
        self.hourly_spent
            .iter()
            .try_fold(0u64, |acc, x| acc.checked_add(*x))
            .ok_or(error!(LeashError::MathOverflow))
    }

    /// Adds `amount` to the slot of the latest hour (call after `roll_to`).
    pub fn record(&mut self, amount: u64) -> Result<()> {
        let slot = self.last_hour.rem_euclid(WINDOW_HOURS as i64) as usize;
        self.hourly_spent[slot] = self.hourly_spent[slot]
            .checked_add(amount)
            .ok_or(LeashError::MathOverflow)?;
        Ok(())
    }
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
