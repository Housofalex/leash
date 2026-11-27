use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

use crate::{constants::*, error::LeashError, state::Leash};

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        mut,
        seeds = [LEASH_SEED, leash.owner.as_ref(), leash.agent.as_ref()],
        bump = leash.bump,
        has_one = owner @ LeashError::Unauthorized
    )]
    pub leash: Account<'info, Leash>,
    pub system_program: Program<'info, System>,
}

pub fn handle_deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
    let accounts = Transfer {
        from: ctx.accounts.owner.to_account_info(),
        to: ctx.accounts.leash.to_account_info(),
    };
    transfer(CpiContext::new(anchor_lang::system_program::ID, accounts), amount)
}
