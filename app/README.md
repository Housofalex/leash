# Leash web app

Next.js + TypeScript + Tailwind dashboard for the Leash Solana program (devnet).
See the main [README](../README.md#web-app-app) for setup.

```bash
npm install
cp .env.example .env.local   # fill in AGENT_KEYPAIR_PATH (and optionally ANTHROPIC_API_KEY)
npm run dev                  # http://localhost:3000 (dashboard: /app)
```

| Script | What |
|---|---|
| `npm run dev` | Start the app locally |
| `npm run build` | Production build (also type-checks) |
| `npm run lint` | Lint |
| `npm run sync-idl` | Copy the IDL + types from `../target` after `anchor build` |
| `npm run smoke:owner` | Devnet test of all owner actions (CLI wallet as owner) |
| `node scripts/screenshots.mjs <dir>` | Desktop + phone screenshots (dev server; `/app?preview=1` sample data is dev-only) |
| `npm run smoke:agent` | Devnet test of the four "Blocked by Leash" reasons (needs `npm run dev`) |
| `npm run smoke:multi` | Devnet test of a second agent; checks the saved activity log when Supabase is on |
| `npm test` | Leash math and time formatting |
| `npm run test:security` | API security checks (needs `npm run dev`) |
| `npm run test:db` | Supabase migration in an in-memory Postgres |
| `npm run test:activity` | Owner-transaction decoding and activity merging |
| `npm run mock:supabase` / `npm run test:storage` | Storage end to end against a local Supabase stand-in |
| `npm run test:keys` | Agent key encryption |
| `npm run test:invoice` | Invoice validation, including prompt-injection cases |
| `npm run test:integrations` | Requests to ElevenLabs and Firecrawl (stubbed) |
| `npm run migrate-agent-keys` | Move agent key files into Supabase, encrypted (`-- --dry-run` to preview) |
