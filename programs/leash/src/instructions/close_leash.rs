use anchor_lang::prelude::*;

use crate::{constants::*, error::LeashError, state::Leash};

#[derive(Accounts)]
pub struct CloseLeash<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    // close = owner: Anchor sends ALL the SOL (including the rent) to the owner
    // and deletes the account.
    #[account(
        mut,
        seeds = [LEASH_SEED, leash.owner.as_ref(), leash.agent.as_ref()],
        bump = leash.bump,
        has_one = owner @ LeashError::Unauthorized,
        close = owner
    )]
    pub leash: Account<'info, Leash>,
}

pub fn handle_close_leash(_ctx: Context<CloseLeash>) -> Result<()> {
    // Nothing else to do: the `close = owner` rule above does the work.
    Ok(())
}
