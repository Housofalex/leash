# Leash

**On-chain spending rules for AI agents and trading bots on Solana.**

Leash gives an agent a budget instead of a wallet. The money sits in a program-owned account, and a
Solana program checks every payment against rules set by the owner. A buggy, prompt-injected or
compromised agent cannot spend outside those rules, because the agent's own code never enforces them.

- **Live demo:** _coming soon_ <!-- add the deployed URL -->
- **Demo video:** _coming soon_ <!-- add the video URL -->
- **Program (devnet):** [`qV2n22wCxc4e7kznweass2dAK2C8hTqrc1VWXJxogCK`](https://explorer.solana.com/address/qV2n22wCxc4e7kznweass2dAK2C8hTqrc1VWXJxogCK?cluster=devnet)

---

## The problem

Copy-trading bots and AI agents are only useful if they can act on their own, so they ask for access
to a wallet. A normal wallet has no limits: whoever holds the key can move everything. A single bug,
prompt injection or leaked key is enough to drain it. Limits written into the agent's code do not
help, because that code is exactly what fails.

## The solution

Leash separates **holding** money from **spending** it:

- The owner's SOL lives in a **vault account** (a PDA) owned by the Leash program. No private key
  exists for it.
- The agent gets its **own keypair**. That key can do one thing: ask the program to make a payment.
- The program validates every payment **on-chain** before any lamports move. If a rule fails, the
  whole transaction fails.
- Only the owner can deposit, withdraw, pause, change rules or close the vault.
- One owner can run **several agents**: each gets its own leash (PDA per owner and agent) with its
  own rules, budget and pause switch, plus a "pause all" action.

## How it works

The owner sets four rules per agent:

| Rule | Effect |
|---|---|
| **Daily limit** | Maximum total spend in **any** 24-hour period (rolling, no reset moment to exploit). |
| **Per-payment limit** | Maximum size of any single payment. |
| **Allowlist** | Up to 10 recipient addresses. Every other address is refused. |
| **Pause** | Emergency stop. No payments until the owner unpauses. |

When the agent calls `agent_pay`, the program checks, in order: paused, recipient allowed,
per-payment limit, the rolling daily limit, and that the vault stays rent-exempt. All arithmetic is
checked.

**Rolling limit.** The leash keeps 25 hourly slots (the current clock hour and the 24 before it).
Each payment is added to its hour's slot; slots older than that are cleared before every payment,
and a payment is accepted only if all slots plus the new amount stay within the daily limit.
Because the slots always cover at least the last 24 hours, the agent can never spend more than
the daily limit in any 24-hour period. The trade-off is conservative: spent SOL becomes available
again up to one hour later than strictly necessary. (A linearly decaying counter was rejected: it
allows up to twice the limit within 24 hours.)

**When a rule is broken**, the instruction returns a specific error (`Paused`,
`RecipientNotAllowed`, `OverTxLimit`, `OverDailyLimit` or `InsufficientFunds`), the transaction is
rejected and no SOL leaves the vault. The web app submits agent payments without preflight, so a
rejected attempt is recorded on-chain and visible on the explorer as proof. Every successful payment
emits a `PaymentMade` event for auditing.

### Instructions

| Instruction | Signer | Description |
|---|---|---|
| `create_leash(agent, daily_limit, per_tx_limit, allowlist)` | owner | Creates the vault PDA with its rules |
| `deposit(amount)` | owner | Funds the vault via a System Program transfer |
| `agent_pay(amount)` | agent | Pays an allowlisted recipient if every rule passes |
| `update_rules(daily_limit, per_tx_limit, allowlist)` | owner | Replaces limits and allowlist |
| `set_paused(paused)` | owner | Pauses or resumes the agent |
| `withdraw(amount)` | owner | Withdraws SOL, never below the rent-exempt minimum |
| `close_leash()` | owner | Closes the vault and returns all SOL to the owner |
| `upgrade_leash()` | owner | Resizes a leash created before the rolling limit, keeping its rules, SOL and recent spend |

## Architecture

```
 Owner (Phantom)                     Agent server (Next.js API routes)
      |  create / deposit / rules /       |  POST /api/agent/understand  -> Anthropic API (request -> payment)
      |  pause / withdraw / close          |  POST /api/agent/pay         -> signs agent_pay with the agent key
      v                                    v
 +----------------------------------------------------------------------+
 |  Leash program (Anchor, Solana devnet)                               |
 |  Leash PDA  seeds = ["leash", owner, agent]                          |
 |  owner, agent, daily_limit, per_tx_limit, spent_today, window_start, |
 |  paused, allowlist[<=10], bump   +   the vault's lamports            |
 +----------------------------------------------------------------------+
```

- **Solana program** (`programs/leash/`): Anchor program. One PDA per owner/agent pair stores the
  rules and holds the SOL. Deposits use a System Program CPI; payouts adjust lamports directly
  because the program owns the account.
- **Web app** (`app/`): Next.js site with a 3D scroll-driven intro, product pages and the owner
  dashboard. Owner actions are signed in Phantom and sent through the Anchor client.
- **Agent** (`app/src/app/api/`): server-side routes. Agent keypairs (a shared default agent and
  app-managed agents bound to the wallet that created them) are stored outside the repository and
  never reach the browser. Every route that acts requires a wallet sign-in: the owner signs a
  one-time message, the server issues a short-lived session, and payments always use the session's
  wallet as the leash owner. A natural-language request is turned into a
  structured payment intent by Claude (Anthropic API) with schema-validated output; the server then
  checks that the recipient address appears verbatim in the request. The owner confirms before the
  agent signs. Without an API key, a deterministic parser is used instead.

## Tech stack

| Layer | Technology |
|---|---|
| Program | Rust, Anchor 1.1, Solana (devnet) |
| Tests | LiteSVM (in-process Solana VM), Rust |
| Web | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| 3D | three.js, React Three Fiber, drei (Verlet rope simulation, no physics engine) |
| Wallet | Solana Wallet Adapter (Phantom), `@solana/web3.js`, `@anchor-lang/core` |
| Agent | Anthropic API (`claude-haiku-4-5`, structured outputs) via `@anthropic-ai/sdk` |
| Fonts | Geist and Geist Mono, self-hosted through `next/font` |

Privacy: no analytics, no cookies, no third-party requests at runtime. The only browser storage is a
local flag that remembers whether the dashboard tour was seen.

## Getting started

### Prerequisites

- Rust 1.89.0 (pinned in `rust-toolchain.toml`), Solana CLI 3.x, Anchor CLI 1.x
- Node.js 20+ and npm
- Phantom wallet set to **Devnet** (Settings > Developer settings > Testnet mode)

### Program: build and test

```bash
anchor build      # compiles the program and generates the IDL
cargo test        # runs the LiteSVM tests in programs/leash/tests/
```

The 16 tests cover the full lifecycle, every `agent_pay` failure (paused, recipient not allowed,
over the per-payment limit, over the daily limit, below rent minimum, wrong signer), invalid rules,
owner-only access, and the rolling limit: a burst around the old reset time is refused, spend frees
only after 24 hours, payments expire individually, a randomized 400-payment schedule never exceeds
the limit in any 24-hour period, and leashes in the previous layout upgrade safely (spend carried
over, owner only, full allowlists).

To deploy your own copy: `anchor deploy --provider.cluster devnet`, then update the program ID in
`Anchor.toml` and `programs/leash/src/lib.rs`.

### Web app: run

```bash
cd app
npm install
cp .env.example .env.local
npm run dev        # http://localhost:3000, dashboard at /app
```

Create and fund an agent keypair outside the repository:

```bash
solana-keygen new -o ~/.config/leash/agent-keypair.json
solana transfer <AGENT_ADDRESS> 0.1 --allow-unfunded-recipient --url devnet
```

`app/.env.local`:

| Variable | Required | Description |
|---|---|---|
| `AGENT_KEYPAIR_PATH` | yes | Absolute path to the agent keypair file |
| `ANTHROPIC_API_KEY` | no | Enables the Claude request reader; without it a simple parser is used |
| `SESSION_SECRET` | yes (production) | Random secret for wallet sessions, e.g. `openssl rand -hex 32` |
| `AGENT_KEYS_DIR` | no | Folder for app-managed agent keys (default `~/.config/leash/agents`) |
| `ANTHROPIC_DAILY_LIMIT`, `ANTHROPIC_DAILY_LIMIT_PER_WALLET` | no | Hard daily caps on AI calls (default 200 and 40) |
| `NEXT_PUBLIC_RPC_URL` | no | Custom devnet RPC endpoint |

After `anchor build`, run `npm run sync-idl` to copy the new IDL into the app.

### End-to-end tests on devnet

With the dev server running (uses the Solana CLI wallet as owner):

```bash
npm run smoke:owner     # create, deposit, update, pause, unpause, withdraw, invalid rules rejected
npm run smoke:agent     # signed-in /api/agent/pay: RecipientNotAllowed, OverTxLimit, Paused, OverDailyLimit
npm run smoke:multi     # a second, app-managed agent with its own leash, rules and pause
npm run test:security   # sign-in, replay, forged tokens, agent ownership, input validation, key file permissions
```

`npm test` checks the dashboard's leash math with realistic balances, `npm run build` type-checks
and builds the app, and `npm run lint` runs ESLint (including a guard against unsafe bn.js calls).

## Project layout

```
programs/leash/src/          Anchor program
  lib.rs                     instruction entry points
  state.rs                   Leash account, rule validation, PaymentMade event
  error.rs, constants.rs
  instructions/              one file per instruction
programs/leash/tests/        LiteSVM tests
app/src/app/                 pages (/, /product, /how-to-use, /roadmap, /legal, /app) and API routes
app/src/components/          dashboard, agent panel, intro, site frame
app/src/components/three/    3D scene, rope simulation, exploded view
app/src/lib/                 program client helpers, IDL, request parser
app/scripts/                 devnet smoke tests, screenshot tooling
```

## Hackathon

Built for the **Dev3pack Solana hackathon**.

Tracks entered: _to be added_ <!-- list the tracks -->

## Roadmap

- [x] On-chain rules on devnet: daily limit, per-payment limit, allowlist, pause
- [x] Owner dashboard with explorer links for every transaction
- [x] Agent with natural-language payment requests and owner confirmation
- [x] On-chain rejection demo ("Blocked by Leash")
- [x] 3D product site with guided intro
- [x] Multiple agents per owner, each with its own rules, budget and pause, plus pause all
- [x] Wallet sign-in, rate limits and AI budget caps for the agent API
- [x] Rolling 24-hour limit (no burst at a reset moment)
- [ ] Multisig upgrade authority
- [ ] Security audit and mainnet deployment
- [ ] SPL token support (USDC and other stablecoins)
- [ ] Voice control
- [ ] Mobile app

## Security

See [SECURITY.md](SECURITY.md) for the threat model, what is protected, the review results and
known limits. Devnet only; not audited.

## License

[MIT](LICENSE) © 2026 Slix

Leash is an independent project built on Solana. It is not affiliated with or endorsed by the Solana
Foundation. Devnet only; no real funds.
