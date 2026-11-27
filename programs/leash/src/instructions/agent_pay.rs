use anchor_lang::prelude::*;

use crate::{constants::*, error::LeashError, state::*};

#[derive(Accounts)]
pub struct AgentPay<'info> {
    #[account(
        mut,
        seeds = [LEASH_SEED, leash.owner.as_ref(), leash.agent.as_ref()],
        bump = leash.bump,
        has_one = agent @ LeashError::Unauthorized,
        constraint = leash.to_account_info().data_len() >= 8 + Leash::INIT_SPACE @ LeashError::LeashNeedsUpgrade
    )]
    pub leash: Account<'info, Leash>,
    pub agent: Signer<'info>,
    /// CHECK: any address can receive SOL; we check it is in the allowlist below.
    #[account(mut)]
    pub recipient: UncheckedAccount<'info>,
}

pub fn handle_agent_pay(ctx: Context<AgentPay>, amount: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let recipient_key = ctx.accounts.recipient.key();
    let leash = &mut ctx.accounts.leash;

    require!(!leash.paused, LeashError::Paused);

    require!(
        leash.allowlist.contains(&recipient_key),
        LeashError::RecipientNotAllowed
    );

    require!(amount <= leash.per_tx_limit, LeashError::OverTxLimit);

    // Rolling limit: the slots cover at least the last 24 hours, so this payment plus
    // everything already spent in any 24-hour period ending now stays within the limit.
    leash.roll_to(hour_of(now));
    let new_spent = leash
        .rolling_spent()?
        .checked_add(amount)
        .ok_or(LeashError::MathOverflow)?;
    require!(new_spent <= leash.daily_limit, LeashError::OverDailyLimit);

    let available = spendable_lamports(&leash.to_account_info())?;
    require!(amount <= available, LeashError::InsufficientFunds);

    leash.record(amount)?;
    leash.spent_today = new_spent; // rolling total after this payment
    leash.window_start = now;      // time of the latest payment
    // The program owns the PDA, so lamports are moved directly (checked arithmetic).
    leash.sub_lamports(amount)?;
    ctx.accounts.recipient.add_lamports(amount)?;

    emit!(PaymentMade {
        leash: leash.key(),
        agent: leash.agent,
        recipient: recipient_key,
        amount,
        spent_today: new_spent,
        timestamp: now,
    });
    Ok(())
}
