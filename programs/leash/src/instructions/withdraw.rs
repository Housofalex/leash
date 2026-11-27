use anchor_lang::prelude::*;

use crate::{constants::*, error::LeashError, state::*};

#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        mut,
        seeds = [LEASH_SEED, leash.owner.as_ref(), leash.agent.as_ref()],
        bump = leash.bump,
        has_one = owner @ LeashError::Unauthorized
    )]
    pub leash: Account<'info, Leash>,
}

pub fn handle_withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
    // The account must stay rent-exempt.
    let available = spendable_lamports(&ctx.accounts.leash.to_account_info())?;
    require!(amount <= available, LeashError::InsufficientFunds);

    ctx.accounts.leash.sub_lamports(amount)?;
    ctx.accounts.owner.add_lamports(amount)?;
    Ok(())
}
