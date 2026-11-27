use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

use crate::{constants::*, error::LeashError, state::*};

#[derive(Accounts)]
pub struct UpgradeLeash<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    /// CHECK: may still use the previous, smaller layout, so it cannot be loaded as `Account<Leash>`
    /// yet. Validated by hand: program-owned, Leash discriminator, stored owner == signer, canonical PDA.
    #[account(mut, owner = crate::ID)]
    pub leash: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_upgrade_leash(ctx: Context<UpgradeLeash>) -> Result<()> {
    let info = ctx.accounts.leash.to_account_info();
    let new_len = 8 + Leash::INIT_SPACE;
    let old_len = info.data_len();
    {
        let data = info.try_borrow_data()?;
        require!(data.len() >= 72 && &data[..8] == Leash::DISCRIMINATOR, LeashError::Unauthorized);
        let owner = Pubkey::try_from(&data[8..40]).map_err(|_| LeashError::Unauthorized)?;
        let agent = Pubkey::try_from(&data[40..72]).map_err(|_| LeashError::Unauthorized)?;
        require_keys_eq!(owner, ctx.accounts.owner.key(), LeashError::Unauthorized);
        let (pda, _) = Pubkey::find_program_address(&[LEASH_SEED, owner.as_ref(), agent.as_ref()], &crate::ID);
        require_keys_eq!(pda, info.key(), LeashError::Unauthorized);
    }
    require!(old_len < new_len, LeashError::AlreadyUpgraded);

    // The owner pays the extra rent, so the agent's spendable balance does not shrink.
    let rent = Rent::get()?;
    let extra = rent
        .minimum_balance(new_len)
        .checked_sub(rent.minimum_balance(old_len))
        .ok_or(LeashError::MathOverflow)?;
    transfer(
        CpiContext::new(
            anchor_lang::system_program::ID,
            Transfer { from: ctx.accounts.owner.to_account_info(), to: info.clone() },
        ),
        extra,
    )?;

    info.resize(new_len)?;
    info.try_borrow_mut_data()?[old_len..].fill(0);

    // Carry over what was spent in the old fixed window so the switch cannot open a burst.
    let mut leash = Leash::try_deserialize(&mut &info.try_borrow_data()?[..])?;
    let now = Clock::get()?.unix_timestamp;
    let hour = hour_of(now);
    leash.hourly_spent = [0; WINDOW_HOURS];
    leash.last_hour = hour;
    let window_age = now.checked_sub(leash.window_start).ok_or(LeashError::MathOverflow)?;
    if window_age < DAY_SECONDS {
        let carried = leash.spent_today;
        leash.record(carried)?;
    } else {
        leash.spent_today = 0;
    }
    leash.try_serialize(&mut &mut info.try_borrow_mut_data()?[..])?;
    Ok(())
}
