use anchor_lang::prelude::*;

// PDA seed prefix: [LEASH_SEED, owner, agent].
#[constant]
pub const LEASH_SEED: &[u8] = b"leash";

#[constant]
pub const MAX_ALLOWLIST: u8 = 10;

#[constant]
pub const DAY_SECONDS: i64 = 24 * 60 * 60;

#[constant]
pub const HOUR_SECONDS: i64 = 60 * 60;

// Hourly spend slots for the rolling limit: the current hour plus the 24 before it.
pub const WINDOW_HOURS: usize = 25;
