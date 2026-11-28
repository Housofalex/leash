# Security

Leash is a hackathon prototype. It runs on **Solana devnet only**, handles no real funds, and has
**not been audited**. Do not use it with mainnet assets.

Please report security issues through a GitHub issue on this repository (do not include exploit
details for anything that could affect other users; ask for a private channel instead).

## Threat model

| Actor | Assumed capability | What must hold |
|---|---|---|
| Compromised or buggy agent | Holds the agent key, can call the program directly | Can only pay allowlisted recipients, within the per-payment and daily limits, while not paused |
| Anonymous internet user | Can call every public API route | Cannot make any agent pay, cannot create agents, cannot spend the Anthropic, ElevenLabs or Firecrawl budget |
| Malicious invoice page | Controls everything on a page the owner pastes | Cannot change who gets paid or how much without it being printed on the page and confirmed by the owner; cannot bypass the on-chain allowlist and limits |
| Database leak | Reads every Supabase table | Gets no usable agent keys (encrypted; the key is not in the database) and no IP addresses |
| Another signed-in wallet | Has its own valid session | Cannot use or see another wallet's managed agents, leashes, activity or agent names |
| Holder of the public Supabase keys | Can call the Supabase REST API with the anon/publishable key | Can read, write or call nothing |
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

**Storage (Supabase, optional).**
- Only the server talks to the database, with a secret key read from a non-public env var in a
  `server-only` module; the production client bundle is checked to contain no Supabase code.
- Every table has Row Level Security enabled and no policies; all privileges on tables and
  functions are revoked from `public`, `anon` and `authenticated` and granted to `service_role`
  only. `npm run test:db` verifies this against the real migration.
- The browser reads activity and names only through `/api/activity` and `/api/agent-names`, which
  require a wallet session and filter by the session's wallet.
- Agent payments are logged by the server from the transaction it sent. Owner actions are signed in
  the browser, which reports only the signature; the server fetches the transaction from the chain
  and saves an entry only if the owner signed it and it touches that agent's leash (kind, amount
  and result are decoded on the server, not taken from the browser).
- Stored data: wallet and agent addresses, kind, amount, recipient, result, rule-error name,
  transaction signature, timestamps. No IP addresses: rate-limit keys are HMAC-SHA256 hashes.
- Sign-in challenges are deleted when used (single use across instances); sessions are stored
  server-side and checked on every request (cached up to 30 seconds per instance), so they can be
  revoked by deleting the row.
- If the database is unreachable, rate limits and the AI budget fall back to in-memory counting;
  sign-in returns 503 and session checks fail (401) rather than being skipped; activity logging never blocks
  a payment.

**Agent keys at rest.** With Supabase and `AGENT_KEYS_ENCRYPTION_KEY`, app-managed agent keys are
stored in `managed_agents` encrypted with AES-256-GCM (random 96-bit IV per key, 128-bit tag). The
32-byte encryption key exists only in the server environment. The agent address and owner are
bound to each ciphertext as associated data, so copying a row onto another agent or owner makes
decryption fail; a decrypted key is also checked against its address. Without the encryption key,
keys stay in private files (local development only; refused on Vercel). The default agent can be
supplied as `AGENT_SECRET_KEY` instead of a file. `npm run test:keys` covers tampering, wrong keys
and swapped rows.

**Voice (ElevenLabs).** The microphone starts only when the owner clicks Speak (Permissions-Policy
allows it for this origin only) and stops on the second click or after 60 seconds. Audio goes to
`/api/voice/transcribe` (session required, audio types only, 2 MB limit) and is forwarded to
ElevenLabs; Leash stores neither audio nor transcripts. The transcript is handled exactly like typed
text: parsed, explained, confirmed by the owner. Spoken answers come from `/api/voice/speak`
(session, 400 characters, control characters removed). Both count against a daily cap
(`ELEVENLABS_DAILY_LIMIT`, default 300; per wallet 60) plus per-minute rate limits.

**Invoices (Firecrawl).** `/api/agent/invoice` needs a session, accepts only public http(s) links
(no credentials, no localhost or private addresses) and counts against a daily cap
(`FIRECRAWL_DAILY_LIMIT`, default 100; per wallet 20). The extraction prompt tells Firecrawl to ignore
instructions on the page, but the defense does not rely on it: the extracted address must be a valid
Solana address printed verbatim on the page, the amount must be a strict positive decimal that also
appears on the page, the currency must be SOL, and display text is stripped of markup and control
characters. The explanation shown and spoken to the owner is written by Leash, never by the page.
Pages that mention several addresses or contain text aimed at AI assistants get visible warnings.
Nothing is paid without the owner's confirmation, and the on-chain allowlist and limits still apply.

**Web.** Content Security Policy (only this origin plus the devnet RPC), `frame-ancestors 'none'`,
`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` (microphone for this origin only,
everything else off), `media-src 'self' blob:` for spoken answers, HSTS in production, no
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

### Supabase storage (follow-up review, 2026-11-28)

| # | Severity | Finding | Status |
|---|---|---|---|
| 19 | High (prevented) | A browser could forge activity entries (fake payments, other wallets) | Owner entries are derived on the server from the on-chain transaction, which must be signed by the session's wallet and touch that agent's leash; agent payments are logged by the server only (tested with made-up signatures) |
| 20 | High (prevented) | Supabase's public API could expose the tables | RLS on, no policies, privileges revoked from the public roles (tested) |
| 21 | Medium | In-memory challenges, sessions and limits broke or weakened on multiple instances | Fixed: stored in Postgres when Supabase is configured; atomic counter function |
| 22 | Medium | Rate-limit keys contained IP addresses | Fixed: keys are HMAC hashes before storage |
| 23 | Low | Empty `ANTHROPIC_DAILY_LIMIT=` in `.env.local` was read as 0, silently disabling the AI | Fixed: empty values use the defaults |
| 24 | Low | Agent names were stored only in localStorage | Optional server copy per wallet (max 50, validated); still display data only |

### Voice, invoices and Vercel readiness (follow-up review, 2026-11-28)

| # | Severity | Finding | Status |
|---|---|---|---|
| 25 | High (prevented) | Anyone could burn ElevenLabs or Firecrawl credits | Session required, per-minute limits per IP and wallet, hard daily caps shared across instances |
| 26 | High (prevented) | Prompt injection in an invoice page could redirect a payment or inflate it | Strict validation against the page text, Leash-written explanation, warnings, owner confirmation, on-chain allowlist and limits (tested with an injected page and a fooled extractor) |
| 27 | High (prevented) | Agent key files would be lost on serverless hosts, and plain keys in a database would leak with it | AES-256-GCM with the key only in env, bound to address and owner; file creation refused on Vercel |
| 28 | Medium (prevented) | The invoice reader could be pointed at internal addresses | Firecrawl fetches the page, not this server; local and private hosts are refused anyway |
| 29 | Medium | A Postgres check constraint used a regex repeat count above 255, which Postgres rejects | Fixed before release (caught by `npm run test:db`) |
| 30 | Low | Audio uploads could be large | 2 MB limit enforced while streaming, audio content types only |
| 31 | Info | Losing `AGENT_KEYS_ENCRYPTION_KEY` makes stored agent keys unusable (their leashes can still be closed by the owner, returning the SOL) | Documented; keep a backup of the key |

`npm run test:security` repeats these checks against a running server; `npm run test:storage`
covers the storage layer against a local stand-in or the real project; `npm run test:invoice`,
`test:integrations` and `test:keys` cover invoices, the ElevenLabs/Firecrawl requests and key
encryption.

## Known limits

- Devnet only, not audited, upgradeable program by a single key (see #7).
- The rolling limit is conservative by up to one hour: spend becomes available again at the first
  full hour after it is 24 hours old.
- Without Supabase, rate limits, AI caps, sign-in nonces and sessions are kept in memory per server
  instance. Configure Supabase (and `SESSION_SECRET`) before running more than one instance.
- Agent keys are decrypted in server memory when used. The encryption key is a server environment
  variable, so a full server compromise exposes agent keys (still bound by each leash's rules).
- ElevenLabs and Firecrawl are third-party processors: recordings and invoice pages are sent to
  them. Model IDs and APIs are configurable because these services change.
- Activity entries for owner actions are saved only while the owner has a sign-in session in that
  tab (to avoid extra wallet prompts); actions taken without a session stay in the session log.
- The shared default agent and all managed agents are hot keys on the server. A full server
  compromise exposes them, but they can still only act within each leash's on-chain rules, and the
  owner can pause or close a leash at any time.
- The CSP allows inline scripts (required by Next.js without nonces).
