use anchor_lang::prelude::*;

use crate::{constants::*, error::LeashError, state::*};

// Shared by update_rules and set_paused.
#[derive(Accounts)]
pub struct OwnerOnly<'info> {
    pub owner: Signer<'info>,
    #[account(
        mut,
        seeds = [LEASH_SEED, leash.owner.as_ref(), leash.agent.as_ref()],
        bump = leash.bump,
        has_one = owner @ LeashError::Unauthorized
    )]
    pub leash: Account<'info, Leash>,
}

pub fn handle_update_rules(
    ctx: Context<OwnerOnly>,
    daily_limit: u64,
    per_tx_limit: u64,
    allowlist: Vec<Pubkey>,
) -> Result<()> {
    validate_rules(daily_limit, per_tx_limit, &allowlist)?;

    let leash = &mut ctx.accounts.leash;
    leash.daily_limit = daily_limit;
    leash.per_tx_limit = per_tx_limit;
    leash.allowlist = allowlist;
    Ok(())
}
