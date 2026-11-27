# Security

Leash is a hackathon prototype. It runs on **Solana devnet only**, handles no real funds, and has
**not been audited**. Do not use it with mainnet assets.

Please report security issues through a GitHub issue on this repository (do not include exploit
details for anything that could affect other users; ask for a private channel instead).

## Threat model

| Actor | Assumed capability | What must hold |
|---|---|---|
| Compromised or buggy agent | Holds the agent key, can call the program directly | Can only pay allowlisted recipients, within the per-payment and daily limits, while not paused |
| Anonymous internet user | Can call every public API route | Cannot make any agent pay, cannot create agents, cannot spend the Anthropic budget |
| Another signed-in wallet | Has its own valid session | Cannot use or see another wallet's managed agents or leashes |
| Malicious web content / XSS | Injects script into the page | Blocked by CSP; no secrets exist in the browser |
| Attacker with repository access | Reads the public repo and its history | Finds no keys, tokens or `.env` files |

## What is protected

**On-chain (the core guarantee).** The vault is a PDA (`["leash", owner, agent]`) owned by the
program, so no private key can move its SOL. `agent_pay` requires the agent's signature and
checks, in order: pause, allowlist, per-payment limit, rolling 24-hour limit, rent-exempt minimum. All
owner instructions require the owner's signature and `has_one = owner`. Accounts are validated by
type, seeds and stored bump; `init` prevents re-initialisation; `close = owner` closes safely;
arithmetic is checked.

**Agent server.**
- Agent keys are loaded only in server code (`server-only`), stored outside the repository
  (`AGENT_KEYPAIR_PATH`, `AGENT_KEYS_DIR`, files `0600`, directory `0700`), never logged or returned.
- Every route that acts or spends requires a **wallet session**: the owner signs a one-time,
  5-minute challenge (Ed25519, single-use nonce); the server issues an HMAC-signed token valid for
  1 hour. The owner is always taken from the session, never from the request body, so a wallet
  can only trigger agents on its own leashes.
- Managed agents are bound to the wallet that created them (max 8 per wallet, 50 per server).
- Rate limits on every API route (per IP and per wallet), 8 KB request body limit, strict input
  validation (public keys, amount format), generic error messages.
- Anthropic usage: hard daily caps (`ANTHROPIC_DAILY_LIMIT`, default 200; per wallet 40).
  Model output is validated by schema, and the recipient must appear verbatim in the request.
  The owner confirms every payment.

**Web.** Content Security Policy (only this origin plus the devnet RPC), `frame-ancestors 'none'`,
`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production, no
`X-Powered-By`. No analytics, no cookies, no third-party requests; fonts are self-hosted. The
dev-only preview mode is removed from production builds.

## Review results (2026-11-27)

| # | Severity | Area | Finding | Status |
|---|---|---|---|---|
| 1 | High | API | `/api/agent/pay` had no authentication: anyone could make the app's agent spend an owner's budget and burn the agent's fee SOL with failed attempts | Fixed: wallet-signed session, owner taken from session |
| 2 | High | API | `/api/agent/understand` had no authentication or limit: anyone could spend the Anthropic budget | Fixed: session required, rate limits, hard daily caps |
| 3 | High | Dependencies | `toml` < 3.0.1-equivalent advisories (prototype pollution, recursion) via `@anchor-lang/core` (only used by Node workspace loading) | Fixed: npm override to `toml@5.0.1` |
| 4 | Medium | API | No rate limiting on any route | Fixed |
| 5 | Medium | Web | No security headers / CSP | Fixed |
| 6 | Medium | Program | Daily window was fixed (reset 24 h after it started), so an agent could spend up to 2x the daily limit around a window boundary | Fixed: rolling limit with 25 hourly slots; no 24-hour period can exceed the limit (randomized and boundary tests). Program upgraded in place; older leashes must run `upgrade_leash`, which carries over recent spend, before the agent can pay |
| 7 | Medium | Operations | Program upgrade authority is a single key; whoever holds it could deploy code that drains every vault | Open: planned (multisig upgrade authority, see roadmap) before mainnet |
| 8 | Low | API | Error responses could include raw RPC/SDK error text | Fixed: generic messages, details only in server logs |
| 9 | Low | Build | Dynamic filesystem access made the bundler trace the whole project into server output | Fixed |
| 10 | Low | Dependencies | 15 moderate npm advisories in the Solana RPC/wallet chain (`uuid`, `stream-json` via `jayson`) with no compatible fix; the affected code paths are not used | Accepted |
| 11 | Info | Dependencies | `cargo audit`: no vulnerabilities; 5 unmaintained crates and `rand 0.7.3` (unsound with a custom logger), all from Solana/LiteSVM test tooling, not in the on-chain program | Accepted |
| 12 | Info | Program | No events for owner actions (rules, pause, withdraw), only for payments | Open: nice to have |
| 13 | Info | Secrets | Full git history scanned for keys, tokens and `.env`/keypair files: none found | OK |

### Multiple agents (follow-up review)

| # | Severity | Finding | Status |
|---|---|---|---|
| 14 | High (prevented) | App-managed agents must not be usable by other wallets | Each key is stored with its creator; the pay route only loads keys the session's wallet may use (tested: another wallet gets 403) |
| 15 | Medium (prevented) | Unbounded agent creation could fill the disk | Sign-in required, max 8 per wallet and 50 per server, rate limited |
| 16 | Low (prevented) | Agent addresses used in file paths | Addresses are parsed as Solana public keys first (no path characters); tested with `../` input |
| 17 | Low | Agent names and colors live in localStorage and could be edited by the user | Display data only, validated on load (address, name length, hex color); rules and balances always come from the chain |
| 18 | Info | "Pause all" signs one transaction per agent in a single wallet approval | Each transaction is built in the browser from the program IDL; the wallet shows them before signing |

`npm run test:security` repeats these checks against a running server.

## Known limits

- Devnet only, not audited, upgradeable program by a single key (see #7).
- The rolling limit is conservative by up to one hour: spend becomes available again at the first
  full hour after it is 24 hours old.
- Rate limits, AI caps, sign-in nonces and sessions are kept in memory per server instance; on a
  multi-instance or serverless deployment they apply per instance. Use a shared store (e.g. Redis)
  before scaling out.
- The shared default agent and all managed agents are hot keys on the server. A full server
  compromise exposes them, but they can still only act within each leash's on-chain rules, and the
  owner can pause or close a leash at any time.
- The CSP allows inline scripts (required by Next.js without nonces).
