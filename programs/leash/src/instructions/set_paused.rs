use anchor_lang::prelude::*;

use super::update_rules::OwnerOnly;

// Owner turns the emergency stop on (true) or off (false).
pub fn handle_set_paused(ctx: Context<OwnerOnly>, paused: bool) -> Result<()> {
    ctx.accounts.leash.paused = paused;
    Ok(())
}
