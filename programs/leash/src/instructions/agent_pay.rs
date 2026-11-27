use anchor_lang::prelude::*;

use crate::{constants::*, error::LeashError, state::*};

#[derive(Accounts)]
pub struct AgentPay<'info> {
    // has_one = agent: only the agent saved in the leash can sign this.
    #[account(
        mut,
        seeds = [LEASH_SEED, leash.owner.as_ref(), leash.agent.as_ref()],
        bump = leash.bump,
        has_one = agent @ LeashError::Unauthorized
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

    // 1. The owner can freeze the agent at any time.
    require!(!leash.paused, LeashError::Paused);

    // 2. The agent can only pay addresses the owner approved.
    require!(
        leash.allowlist.contains(&recipient_key),
        LeashError::RecipientNotAllowed
    );

    // 3. One payment cannot be bigger than the per-transaction limit.
    require!(amount <= leash.per_tx_limit, LeashError::OverTxLimit);

    // 4. New day? If 24h have passed, start a fresh window with nothing spent.
    let elapsed = now
        .checked_sub(leash.window_start)
        .ok_or(LeashError::MathOverflow)?;
    if elapsed >= DAY_SECONDS {
        leash.spent_today = 0;
        leash.window_start = now;
    }

    // 5. Total spent in this window must stay within the daily limit.
    let new_spent = leash
        .spent_today
        .checked_add(amount)
        .ok_or(LeashError::MathOverflow)?;
    require!(new_spent <= leash.daily_limit, LeashError::OverDailyLimit);

    // 6. The leash must keep enough SOL to stay rent-exempt.
    let available = spendable_lamports(&leash.to_account_info())?;
    require!(amount <= available, LeashError::InsufficientFunds);

    // All checks passed: record the spend, then move the SOL.
    leash.spent_today = new_spent;
    // Our program owns the leash account, so it can change lamports directly
    // (sub_lamports / add_lamports use checked math and fail on overflow).
    leash.sub_lamports(amount)?;
    ctx.accounts.recipient.add_lamports(amount)?;

    // Tell the world (and any dashboard) that a payment happened.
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
