# Deploying to Vercel

Checklist for running the web app on Vercel. The Solana program is already deployed to devnet;
nothing on-chain changes. Never commit any of the values below.

## 1. Supabase (once)

- [ ] Run every file in `supabase/migrations/` in the Supabase **SQL Editor**, oldest first
      (`20261128000000_leash_storage.sql`, then `20261128120000_managed_agent_keys.sql`). Each is
      safe to run again.
- [ ] If agents were created locally with key files, move their keys into Supabase from your machine
      (needs `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `AGENT_KEYS_ENCRYPTION_KEY` in `app/.env.local`):
      `cd app && npm run migrate-agent-keys -- --dry-run`, then `npm run migrate-agent-keys`.

## 2. Vercel project

- [ ] Import the GitHub repository, set **Root Directory** to `app`, framework **Next.js**.
- [ ] Build command `npm run build`, install command `npm install` (defaults).

## 3. Environment variables (Production, and Preview if used)

Required:

| Variable | What |
|---|---|
| `AGENT_SECRET_KEY` | The default agent's secret key (the JSON array from its keypair file, or base58) |
| `SESSION_SECRET` | Long random value, e.g. `openssl rand -hex 32`. Same value on every instance |
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_SECRET_KEY` | Supabase secret key (`sb_secret_...`) |
| `AGENT_KEYS_ENCRYPTION_KEY` | 64 hex characters, e.g. `openssl rand -hex 32`. Use the **same** value as locally if keys were migrated. Keep a backup |

Optional:

| Variable | What |
|---|---|
| `ANTHROPIC_API_KEY` | Claude reads typed and spoken requests; without it a simple parser is used |
| `ANTHROPIC_DAILY_LIMIT`, `ANTHROPIC_DAILY_LIMIT_PER_WALLET` | Daily AI caps (defaults 200 / 40) |
| `ELEVENLABS_API_KEY` | Voice: speech to text and spoken answers |
| `ELEVENLABS_VOICE_ID`, `ELEVENLABS_STT_MODEL`, `ELEVENLABS_TTS_MODEL` | Voice overrides (defaults `Gubgw9l4dtIoQA9YZHgx`, `scribe_v2`, `eleven_flash_v2_5`) |
| `ELEVENLABS_DAILY_LIMIT`, `ELEVENLABS_DAILY_LIMIT_PER_WALLET` | Daily voice caps (defaults 300 / 60) |
| `FIRECRAWL_API_KEY` | Invoice reading |
| `FIRECRAWL_DAILY_LIMIT`, `FIRECRAWL_DAILY_LIMIT_PER_WALLET` | Daily invoice caps (defaults 100 / 20) |
| `NEXT_PUBLIC_RPC_URL` | Custom devnet RPC (the only public variable; it is visible in the browser) |

Not used on Vercel: `AGENT_KEYPAIR_PATH`, `AGENT_KEYS_DIR` (no persistent disk). Without
`AGENT_KEYS_ENCRYPTION_KEY` and Supabase, creating app-managed agents is refused on Vercel.

## 4. After the first deploy

- [ ] Open `/app`, connect Phantom (devnet) and sign in. The activity section says "Saved history".
- [ ] Check that your agents and their names are listed, and that an agent payment works.
- [ ] Invoice demo: add `7v54NWdBtkjuAFJrLGsS2SXnuk8nKam81mZJeeYxVFi9` to an agent's allowlist, then
      paste `https://<your-domain>/invoice/demo` into **Pay an invoice**. Try
      `https://<your-domain>/invoice/suspicious` to see the prompt-injection warnings and the block.
- [ ] Voice: click **Speak**, allow the microphone, say a request; the answer is read aloud.
- [ ] Rotate any key that was ever pasted into a chat, issue or log.
