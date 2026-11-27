use anchor_lang::prelude::*;

// The fixed word used (with owner + agent) to compute the Leash account address.
#[constant]
pub const LEASH_SEED: &[u8] = b"leash";

// The most addresses the agent is allowed to pay.
#[constant]
pub const MAX_ALLOWLIST: u8 = 10;

// One day in seconds. After this much time, the daily spending counter resets.
#[constant]
pub const DAY_SECONDS: i64 = 24 * 60 * 60;
