# Leash

**On-chain spending rules for AI agents and trading bots on Solana.**

Leash gives an agent a budget instead of a wallet. The money sits in a program-owned account, and a
Solana program checks every payment against rules set by the owner. A buggy, prompt-injected or
compromised agent cannot spend outside those rules, because the agent's own code never enforces them.

The live demo runs Claude as the agent's request reader: type or speak a payment request, Claude
turns it into a payment proposal, you confirm, and the Solana program decides. Without an Anthropic
key the app falls back to a deterministic simple reader.

- **Live demo (devnet):** https://leash-rust-nine.vercel.app
- **Demo video:** https://youtu.be/QVORS40qhMU
- **Program ID (devnet):** [`qV2n22wCxc4e7kznweass2dAK2C8hTqrc1VWXJxogCK`](https://explorer.solana.com/address/qV2n22wCxc4e7kznweass2dAK2C8hTqrc1VWXJxogCK?cluster=devnet)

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
  own rules, budget and pause switch, plus "pause all" and "resume all" actions.
- The owner can **type or talk to the agent** (Claude reads the request; ElevenLabs turns speech into
  text and reads the answers aloud), and can hand it an **invoice link** (Firecrawl extraction).
  Either way the owner confirms every payment and the on-chain rules decide.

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
 Owner (Phantom)                     Agent server (Next.js API routes, wallet sign-in required)
      |  create / deposit / rules /       |  POST /api/agent/understand  -> Claude (request -> payment proposal)
      |  pause / withdraw / close          |  POST /api/agent/invoice     -> Firecrawl (invoice page -> proposal)
      |                                    |  POST /api/voice/transcribe  -> ElevenLabs speech to text
      |                                    |  POST /api/voice/speak       -> ElevenLabs text to speech
      |                                    |  POST /api/agent/pay         -> signs agent_pay with the agent key
      v                                    v
 +----------------------------------------------------------------------+
 |  Leash program (Anchor, Solana devnet)                               |
 |  Leash PDA  seeds = ["leash", owner, agent]                          |
 |  owner, agent, daily_limit, per_tx_limit, paused, allowlist[<=10],   |
 |  bump, hourly_spent[25], last_hour   +   the vault's lamports        |
 +----------------------------------------------------------------------+
                                           |
                                           v  (optional, server only)
                                 Supabase Postgres: activity log, agent names,
                                 encrypted agent keys, sessions, rate limits
```

- **Solana program** (`programs/leash/`): Anchor program. One PDA per owner/agent pair stores the
  rules and holds the SOL. (`spent_today` and `window_start` remain in the account from the first,
  fixed-window layout so older leashes can be upgraded in place; the rolling limit uses
  `hourly_spent` and `last_hour`.) Deposits use a System Program CPI; payouts adjust lamports directly
  because the program owns the account.
- **Web app** (`app/`): Next.js site with a 3D scroll-driven intro, product pages and the owner
  dashboard. Owner actions are signed in Phantom and sent through the Anchor client.
- **Agent** (`app/src/app/api/`): server-side routes. Agent keypairs (a shared default agent and
  app-managed agents bound to the wallet that created them) are stored outside the repository and
  never reach the browser. Every route that acts requires a wallet sign-in: the owner signs a
  one-time message, the server issues a short-lived session, and payments always use the session's
  wallet as the leash owner. A natural-language request is turned into a
  structured payment intent by Claude (`claude-haiku-4-5`, schema-validated output); the server then
  checks that the recipient address appears verbatim in the request. The owner confirms before the
  agent signs. Without an API key, after the daily AI cap, or if the API call fails, the
  deterministic simple reader (`app/src/lib/parseRequest.ts`) is used instead.
- **Voice** (`/api/voice/*`): the browser records only after the owner clicks **Speak**; the server
  sends the audio to ElevenLabs Speech to Text (`scribe_v2`) and the transcript goes through the
  normal request flow (so Claude reads spoken requests too). Answers (the explanation, "paid",
  "Blocked by Leash" with the reason) are read aloud with ElevenLabs Text to Speech; a mute toggle
  turns this off. Before speaking, `app/src/lib/speech.ts` leaves out wallet addresses, signatures,
  invoice numbers, links and other long codes (saying "Please check that the wallet address is
  correct, then confirm." instead) and writes numbers as words ("0.01 SOL" becomes "zero point zero
  one SOL"). The text on screen is unchanged.
- **Invoices** (`/api/agent/invoice`): Firecrawl scrapes the page and extracts amount, currency,
  address and purpose with a JSON schema (no Anthropic key needed). The page is untrusted: the
  address and amount must appear verbatim on the page, the currency must be SOL, the text shown to
  the owner is written by Leash, and pages with several addresses or text aimed at AI assistants get
  warnings. Sample invoices: `/invoice/demo` and `/invoice/suspicious`.
- **Storage** (`supabase/migrations/`, `app/src/lib/server/`): optional Supabase Postgres, used
  only by the server with a secret key. It keeps the activity log (agent payments are logged by the
  server itself; owner transactions are reported by the browser and the server reads them back
  from the chain before saving), agent names, sign-in challenges and sessions, and rate-limit
  counters, and app-managed agent keys encrypted with AES-256-GCM (key only in
  `AGENT_KEYS_ENCRYPTION_KEY`). Every table has Row Level Security on and no access for the public
  API roles. Without Supabase keys, everything falls back to memory, localStorage and key files.

## Tech stack

| Layer | Technology |
|---|---|
| Program | Rust, Anchor 1.1, Solana (devnet) |
| Tests | LiteSVM (in-process Solana VM), Rust |
| Web | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| 3D | three.js, React Three Fiber, drei (Verlet rope simulation, no physics engine) |
| Wallet | Solana Wallet Adapter (Phantom), `@solana/web3.js`, `@anchor-lang/core` |
| Agent | Anthropic API (`claude-haiku-4-5`, structured outputs) via `@anthropic-ai/sdk` |
| Storage | Supabase Postgres (optional), via its REST API from the server only; PGlite for tests |
| Voice | ElevenLabs Speech to Text and Text to Speech (optional) |
| Invoices | Firecrawl scrape with JSON-schema extraction (optional) |
| Fonts | Geist and Geist Mono, self-hosted through `next/font` |

Privacy: no analytics, no cookies, and the browser talks only to this site and the devnet RPC. The
browser keeps the tour flag, the voice mute setting and agent names in localStorage, and a one-hour
sign-in session in sessionStorage. With Supabase enabled, the
server stores wallet and agent addresses, amounts, results and transaction signatures; no IP
addresses (rate-limit keys are HMAC hashes) and no personal data.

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
| `AGENT_KEYPAIR_PATH` | yes* | Absolute path to the default agent's keypair file |
| `AGENT_SECRET_KEY` | yes* | The default agent's secret key as text (JSON array or base58), for hosts without a disk. *One of the two |
| `ANTHROPIC_API_KEY` | no | Enables the Claude request reader; without it a simple parser is used |
| `SESSION_SECRET` | yes (production) | Random secret for wallet sessions, e.g. `openssl rand -hex 32` |
| `AGENT_KEYS_DIR` | no | Folder for app-managed agent keys (default `~/.config/leash/agents`) |
| `ANTHROPIC_DAILY_LIMIT`, `ANTHROPIC_DAILY_LIMIT_PER_WALLET` | no | Hard daily caps on AI calls (default 200 and 40) |
| `NEXT_PUBLIC_RPC_URL` | no | Custom devnet RPC endpoint |
| `SUPABASE_URL` | no | Supabase Project URL; enables the activity log, synced names and shared limits |
| `SUPABASE_SECRET_KEY` | no | Supabase secret key (`sb_secret_...`) or legacy `service_role` key. Server only |
| `AGENT_KEYS_ENCRYPTION_KEY` | no (Vercel: yes) | 64 hex characters; stores app-managed agent keys encrypted in Supabase |
| `ELEVENLABS_API_KEY` | no | Enables the microphone and spoken answers |
| `ELEVENLABS_VOICE_ID`, `ELEVENLABS_STT_MODEL`, `ELEVENLABS_TTS_MODEL` | no | Defaults `QngvLQR8bsLR5bzoa6Vv`, `scribe_v2`, `eleven_flash_v2_5` |
| `ELEVENLABS_DAILY_LIMIT`, `ELEVENLABS_DAILY_LIMIT_PER_WALLET` | no | Hard daily caps on voice calls (default 300 and 60) |
| `FIRECRAWL_API_KEY` | no | Enables "Pay an invoice" |
| `FIRECRAWL_DAILY_LIMIT`, `FIRECRAWL_DAILY_LIMIT_PER_WALLET` | no | Hard daily caps on invoice reads (default 100 and 20) |

Deploying to Vercel: see [DEPLOY.md](DEPLOY.md).

### Voice and invoices

Firecrawl reads invoice pages from the internet, so it cannot open `localhost`. Test invoices after
deploying (`https://<your-domain>/invoice/demo`), or with any public invoice page. Add the demo
merchant `7v54NWdBtkjuAFJrLGsS2SXnuk8nKam81mZJeeYxVFi9` to an agent's allowlist to see it paid;
`/invoice/suspicious` shows the prompt-injection warnings and an on-chain block. Voice works locally
in any browser with a microphone (the page must be `localhost` or HTTPS).

### Supabase (optional)

1. Open the Supabase project, go to **SQL Editor**, and run the two files in
   `supabase/migrations/` in order: `20261128000000_leash_storage.sql`, then
   `20261128120000_managed_agent_keys.sql`. Both are safe to run again.
2. Copy the **Project URL** into `SUPABASE_URL` and a **secret key** into `SUPABASE_SECRET_KEY`
   in `app/.env.local` (and in the hosting provider's environment variables). Set `SESSION_SECRET`
   too, so sessions work on every server instance.
3. Restart the app. The dashboard shows "Saved history" under each agent's activity once you sign in.

Without these two variables the app behaves as before: in-memory limits and sessions, names in
localStorage, activity for the current browser session only.

After `anchor build`, run `npm run sync-idl` to copy the new IDL into the app.

### End-to-end tests on devnet

With the dev server running (uses the Solana CLI wallet as owner):

```bash
npm run smoke:owner     # create, deposit, update, pause, unpause, withdraw, invalid rules rejected
npm run smoke:agent     # signed-in /api/agent/pay: RecipientNotAllowed, OverTxLimit, Paused, OverDailyLimit
npm run smoke:multi     # a second, app-managed agent with its own leash, rules and pause
npm run test:security   # sign-in, replay, forged tokens, agent ownership, input validation, key file permissions
```

With Supabase enabled, `smoke:multi` also checks that payments, blocks, the deposit and the pause
appear in the saved activity log.

Storage tests without a Supabase project (in-memory Postgres with the real migration):

```bash
npm run test:db         # migration: rate limiter, AI budget, constraints, RLS and role lockdown
npm run test:activity   # which transactions count as owner actions; merging saved and session entries
npm run test:keys       # agent key encryption: round trip, tampering, swapped rows, key formats
npm run test:invoice    # invoice validation with honest, wrong and prompt-injected extractions
npm run test:speech     # spoken text: no addresses, signatures or invoice numbers; numbers in words
npm run test:integrations # requests sent to ElevenLabs and Firecrawl (stubbed, no keys needed)
npm run mock:supabase   # local stand-in for Supabase's REST API on port 54329, then:
SUPABASE_URL=http://127.0.0.1:54329 SUPABASE_SECRET_KEY=sb_secret_local_test npm run dev
npm run test:storage    # sessions, names, per-wallet activity, encrypted agent keys, hashed rate-limit keys
npm run test:storage -- --real   # the same against the Supabase project in .env.local (test rows removed)
```

`npm run test:live` checks the real ElevenLabs and Firecrawl integrations through the running app
(uses a few real credits). `npm test` checks the dashboard's leash math with realistic balances, `npm run build` type-checks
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
app/src/lib/                 program client helpers, IDL, simple reader, invoice checks, speech text
app/src/lib/server/          sign-in, rate limits, Supabase, activity, names, key vault, voice, invoices
app/src/app/invoice/         sample invoice pages for the demo
app/scripts/                 devnet smoke tests, storage tests, screenshot tooling
supabase/migrations/         SQL for the optional Supabase storage
```

## Hackathon

Built solo during the **Dev3pack Global Hackathon 2026**.

## Prize tracks

**Best App Overall on Solana.** Leash solves a real gap (agents need to spend, but wallets have no
limits) with rules enforced by the Solana program itself (`programs/leash/src/instructions/agent_pay.rs`,
rolling limit in `programs/leash/src/state.rs`), covered by 16 LiteSVM tests and shipped as a live
devnet app with a dashboard, multi-agent support and explorer proof of every payment and block.

**Best Agentic App on Solana.** The agent acts on its own key but can only call `agent_pay`, so a
buggy or prompt-injected agent still cannot break the owner's rules. Claude turns typed or spoken
requests into payment proposals (`app/src/app/api/agent/understand/route.ts`), the agent server signs
(`app/src/app/api/agent/pay/route.ts`), and a rejected payment shows as "Blocked by Leash" with the
on-chain error.

**Best DeFi App on Solana.** Leash is on-chain spending control for automated finance: bots and agents
moving money get a vault with a per-payment limit, a rolling 24-hour limit, a recipient allowlist and
a pause switch, checked with overflow-safe math before any lamports move. One owner can run several
bots, each with its own leash, budget and pause, plus "pause all".

**Best Solana app built with ElevenLabs.** The owner can speak a payment request (Speech to Text,
`scribe_v2`, `app/src/app/api/voice/transcribe/route.ts`) and hear the agent's answers (Text to
Speech, `app/src/app/api/voice/speak/route.ts`). Spoken answers skip wallet addresses, signatures and
invoice numbers and read numbers naturally (`app/src/lib/speech.ts`).

**Best Solana app using Firecrawl.** "Pay an invoice" sends a link to Firecrawl, which scrapes the
page and extracts amount, currency, address and purpose with a JSON schema (`app/src/lib/server/invoice.ts`).
Leash treats the page as untrusted (`app/src/lib/invoice.ts`): values must appear verbatim on the
page, and text aimed at AI assistants or extra addresses trigger prompt-injection warnings (try
`/invoice/suspicious`).

**Best Solana app using Supabase.** Supabase Postgres stores the activity log per agent, agent names
across devices, sessions and rate limits, and app-managed agent keys encrypted with AES-256-GCM
(`supabase/migrations/`, `app/src/lib/server/supabase.ts`, `activity.ts`, `agentNames.ts`,
`keyVault.ts`). Every table has Row Level Security on with no public access; only the server's secret
key can read or write.

## Roadmap

- [x] On-chain rules on devnet: daily limit, per-payment limit, allowlist, pause
- [x] Owner dashboard with explorer links for every transaction
- [x] Agent with natural-language payment requests and owner confirmation
- [x] On-chain rejection demo ("Blocked by Leash")
- [x] 3D product site with guided intro
- [x] Multiple agents per owner, each with its own rules, budget and pause, plus pause all
- [x] Wallet sign-in, rate limits and AI budget caps for the agent API
- [x] Rolling 24-hour limit (no burst at a reset moment)
- [x] Activity log per agent and agent names across devices (Supabase, optional)
- [x] Shared rate limits, AI budget and sessions for multi-instance hosting
- [ ] Multisig upgrade authority
- [ ] Security audit and mainnet deployment
- [ ] SPL token support (USDC and other stablecoins)
- [x] Voice requests and spoken answers (ElevenLabs)
- [x] Invoice payments from a link, with prompt-injection defenses (Firecrawl)
- [x] Ready for Vercel: encrypted agent keys in Supabase, default agent key from env
- [ ] Mobile app

## Security

See [SECURITY.md](SECURITY.md) for the threat model, what is protected, the review results and
known limits. Devnet only; not audited.

## License

[MIT](LICENSE)

Leash is an independent project built on Solana. It is not affiliated with or endorsed by the Solana
Foundation. Devnet only; no real funds.
