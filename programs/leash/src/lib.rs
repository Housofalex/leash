// Leash: a wallet for an AI agent, with spending rules enforced on-chain.
pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("qV2n22wCxc4e7kznweass2dAK2C8hTqrc1VWXJxogCK");

// The list of things you can ask the program to do.
// Each one just forwards to its own file in src/instructions/.
#[program]
pub mod leash {
    use super::*;

    // Owner creates a leash for an agent, with limits and an allowlist.
    pub fn create_leash(
        ctx: Context<CreateLeash>,
        agent: Pubkey,
        daily_limit: u64,
        per_tx_limit: u64,
        allowlist: Vec<Pubkey>,
    ) -> Result<()> {
        crate::instructions::create_leash::handle_create_leash(ctx, agent, daily_limit, per_tx_limit, allowlist)
    }

    // Owner adds SOL to the leash.
    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        crate::instructions::deposit::handle_deposit(ctx, amount)
    }

    // Agent pays an allowlisted recipient, within the limits.
    pub fn agent_pay(ctx: Context<AgentPay>, amount: u64) -> Result<()> {
        crate::instructions::agent_pay::handle_agent_pay(ctx, amount)
    }

    // Owner changes the limits and allowlist.
    pub fn update_rules(
        ctx: Context<OwnerOnly>,
        daily_limit: u64,
        per_tx_limit: u64,
        allowlist: Vec<Pubkey>,
    ) -> Result<()> {
        crate::instructions::update_rules::handle_update_rules(ctx, daily_limit, per_tx_limit, allowlist)
    }

    // Owner pauses or un-pauses the agent.
    pub fn set_paused(ctx: Context<OwnerOnly>, paused: bool) -> Result<()> {
        crate::instructions::set_paused::handle_set_paused(ctx, paused)
    }

    // Owner takes some SOL back.
    pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
        crate::instructions::withdraw::handle_withdraw(ctx, amount)
    }

    // Owner shuts the leash down and gets all SOL back.
    pub fn close_leash(ctx: Context<CloseLeash>) -> Result<()> {
        crate::instructions::close_leash::handle_close_leash(ctx)
    }
}
