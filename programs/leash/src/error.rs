use anchor_lang::prelude::*;

#[error_code]
pub enum LeashError {
    #[msg("The leash is paused: the agent cannot pay right now")]
    Paused,
    #[msg("The recipient is not in the allowlist")]
    RecipientNotAllowed,
    #[msg("The amount is above the per-transaction limit")]
    OverTxLimit,
    #[msg("This payment would go over the daily limit")]
    OverDailyLimit,
    #[msg("You are not allowed to do this")]
    Unauthorized,
    #[msg("The allowlist can have at most 10 addresses")]
    AllowlistTooLong,
    #[msg("The per-transaction limit cannot be bigger than the daily limit")]
    InvalidLimits,
    #[msg("Not enough SOL in the leash (it must keep its rent minimum)")]
    InsufficientFunds,
    #[msg("A number got too big or too small")]
    MathOverflow,
    #[msg("This leash uses an older layout: the owner must upgrade it first")]
    LeashNeedsUpgrade,
    #[msg("This leash is already upgraded")]
    AlreadyUpgraded,
}
