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
