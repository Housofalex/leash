# Leash

**AI agents get a wallet with on-chain spending rules, built on Solana.**

Giving an AI agent a normal wallet is risky: a bug, a prompt injection or a stolen key can drain
it. Leash puts the agent's money behind rules that are enforced **by a Solana program**, not by
the agent's own code. Even a buggy or hacked agent cannot break them.

The owner (a human) sets the rules. The agent can only pay inside them:

- **Allowlist:** the agent can only pay up to 10 approved addresses.
- **Per-payment limit:** a cap on any single payment.
- **Daily limit:** a cap on the total spent per 24-hour window. The window resets on its own.
- **Pause switch:** the owner can freeze the agent instantly.
- **Owner-only control:** only the owner can change the rules, withdraw or close. The agent can't.

Every successful payment emits a `PaymentMade` event, so dashboards can audit the agent.

## Deployment (devnet)

| | |
|---|---|
| Program ID | `qV2n22wCxc4e7kznweass2dAK2C8hTqrc1VWXJxogCK` |
| Explorer | [View on Solana Explorer (devnet)](https://explorer.solana.com/address/qV2n22wCxc4e7kznweass2dAK2C8hTqrc1VWXJxogCK?cluster=devnet) |

## How it works

Each agent has one `Leash` account, a PDA with seeds `["leash", owner, agent]`. It stores the rules
**and holds the SOL itself**.

| Instruction | Signer | What it does |
|---|---|---|
| `create_leash(agent, daily_limit, per_tx_limit, allowlist)` | owner | Creates the leash with its rules |
| `deposit(amount)` | owner | Adds SOL (System Program transfer) |
| `agent_pay(amount)` | agent | Pays an allowlisted recipient if every rule passes |
| `update_rules(daily_limit, per_tx_limit, allowlist)` | owner | Changes the limits and allowlist |
| `set_paused(paused)` | owner | Emergency stop on or off |
| `withdraw(amount)` | owner | Takes SOL back |
| `close_leash()` | owner | Closes the leash and returns all SOL to the owner |

**Safety details:** checked math everywhere, and `agent_pay` and `withdraw` never take the account
below its rent-exempt minimum.

**Errors:** `Paused`, `RecipientNotAllowed`, `OverTxLimit`, `OverDailyLimit`, `Unauthorized`,
`AllowlistTooLong`, `InvalidLimits`, `InsufficientFunds`, `MathOverflow`.

## Run the tests

The tests run the compiled program inside [LiteSVM](https://github.com/LiteSVM/litesvm), an
in-memory Solana VM, so you don't need a validator.

Requirements: Rust 1.89.0 (picked up from `rust-toolchain.toml`), Solana CLI 3.x and Anchor CLI 1.x.

```bash
anchor build   # compiles the program to target/deploy/leash.so
cargo test     # runs the LiteSVM tests in programs/leash/tests/
```

The tests cover:
- the full lifecycle (create, deposit, pay, update, pause, withdraw, close)
- every `agent_pay` failure: paused, recipient not allowed, over the per-payment limit, over the
  daily limit, below the rent minimum, wrong signer
- invalid rules on create and update
- only the owner can change rules, pause, deposit or close
- the agent cannot withdraw
- the 24h reset (still blocked 1 second before 24h, allowed at exactly 24h)

## Project layout

```
programs/leash/src/
  lib.rs              # entry points for all instructions
  state.rs            # Leash account, shared checks, PaymentMade event
  error.rs            # custom errors
  constants.rs        # seed, max allowlist size, day length
  instructions/       # one file per instruction
programs/leash/tests/
  test_leash.rs       # LiteSVM tests
```

Built for the Dev3pack Solana hackathon.
