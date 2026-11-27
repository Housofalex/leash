use anchor_lang::prelude::*;

use crate::{constants::*, state::*};

// Accounts needed to create a new leash.
#[derive(Accounts)]
#[instruction(agent: Pubkey)]
pub struct CreateLeash<'info> {
    // The owner signs and pays for the new account.
    #[account(mut)]
    pub owner: Signer<'info>,
    // The new Leash account. Its address comes from "leash" + owner + agent.
    #[account(
        init,
        payer = owner,
        space = 8 + Leash::INIT_SPACE,
        seeds = [LEASH_SEED, owner.key().as_ref(), agent.as_ref()],
        bump
    )]
    pub leash: Account<'info, Leash>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_leash(
    ctx: Context<CreateLeash>,
    agent: Pubkey,
    daily_limit: u64,
    per_tx_limit: u64,
    allowlist: Vec<Pubkey>,
) -> Result<()> {
    // Refuse bad rules before saving anything.
    validate_rules(daily_limit, per_tx_limit, &allowlist)?;

    let leash = &mut ctx.accounts.leash;
    leash.owner = ctx.accounts.owner.key();
    leash.agent = agent;
    leash.daily_limit = daily_limit;
    leash.per_tx_limit = per_tx_limit;
    leash.spent_today = 0;
    leash.window_start = Clock::get()?.unix_timestamp; // the first 24h window starts now
    leash.paused = false;
    leash.allowlist = allowlist;
    leash.bump = ctx.bumps.leash;
    Ok(())
}
