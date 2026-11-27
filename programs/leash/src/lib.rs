// Leash: an AI agent wallet whose spending rules are enforced on-chain.
pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("qV2n22wCxc4e7kznweass2dAK2C8hTqrc1VWXJxogCK");

#[program]
pub mod leash {
    use super::*;

    pub fn create_leash(
        ctx: Context<CreateLeash>,
        agent: Pubkey,
        daily_limit: u64,
        per_tx_limit: u64,
        allowlist: Vec<Pubkey>,
    ) -> Result<()> {
        crate::instructions::create_leash::handle_create_leash(ctx, agent, daily_limit, per_tx_limit, allowlist)
    }

    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        crate::instructions::deposit::handle_deposit(ctx, amount)
    }

    // The only agent-signed instruction; all others require the owner.
    pub fn agent_pay(ctx: Context<AgentPay>, amount: u64) -> Result<()> {
        crate::instructions::agent_pay::handle_agent_pay(ctx, amount)
    }

    pub fn update_rules(
        ctx: Context<OwnerOnly>,
        daily_limit: u64,
        per_tx_limit: u64,
        allowlist: Vec<Pubkey>,
    ) -> Result<()> {
        crate::instructions::update_rules::handle_update_rules(ctx, daily_limit, per_tx_limit, allowlist)
    }

    pub fn set_paused(ctx: Context<OwnerOnly>, paused: bool) -> Result<()> {
        crate::instructions::set_paused::handle_set_paused(ctx, paused)
    }

    pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
        crate::instructions::withdraw::handle_withdraw(ctx, amount)
    }

    pub fn close_leash(ctx: Context<CloseLeash>) -> Result<()> {
        crate::instructions::close_leash::handle_close_leash(ctx)
    }

    // Resizes a leash created with the previous layout to add the rolling-limit slots.
    pub fn upgrade_leash(ctx: Context<UpgradeLeash>) -> Result<()> {
        crate::instructions::upgrade_leash::handle_upgrade_leash(ctx)
    }
}
