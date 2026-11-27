use anchor_lang::prelude::*;

use crate::{constants::*, state::*};

#[derive(Accounts)]
#[instruction(agent: Pubkey)]
pub struct CreateLeash<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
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
    validate_rules(daily_limit, per_tx_limit, &allowlist)?;

    let leash = &mut ctx.accounts.leash;
    leash.owner = ctx.accounts.owner.key();
    leash.agent = agent;
    leash.daily_limit = daily_limit;
    leash.per_tx_limit = per_tx_limit;
    leash.spent_today = 0;
    let now = Clock::get()?.unix_timestamp;
    leash.window_start = now;
    leash.hourly_spent = [0; WINDOW_HOURS];
    leash.last_hour = hour_of(now);
    leash.paused = false;
    leash.allowlist = allowlist;
    leash.bump = ctx.bumps.leash;
    Ok(())
}
