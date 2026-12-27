# Twiggy Genie — Build Progress

## Status Summary
- [x] Dataset inspected (`120` restaurants, `3,000` dishes, `40` intents, `8` injected descriptions identified)
- [x] Phase 1: Project scaffold, Postgres schema (Drizzle), seed 120 restaurants & 3,000 dishes (`tests/phase1-data.test.ts` passed)
- [x] Phase 2: Auth (signup/login, bcrypt passwords, SHA-256 token hashes, profile, `POST /api/eval/token`, user isolation) (`tests/phase2-auth.test.ts` passed)
- [x] Phase 3: Commerce & safety rules (search, Haversine ETA at 25 km/h, IST open hours incl. `18:00-02:00`, diet/allergen hard blocks, monotonic chat restrictions, budget check, confirmation binding/TTL/invalidation, double-submit safety, >₹2,000 second confirm, prompt-injection defense) (`tests/phase3-commerce-safety.test.ts` passed)
- [x] Phase 4: Stateless Streamable HTTP MCP server at `/mcp` (8 typed tools, structured recovery errors, Genie turn guard) (`tests/phase4-mcp.test.ts` passed)
- [x] Phase 5: Genie web app (landing, login, signup, profile with MCP token minting, streaming chat with tool trace, live cart, SSE order tracker)
- [x] Phase 6: Eval harness (`scripts/eval.ts` written with retries, DB/tool verification, failure trace saving — awaiting `GEMINI_API_KEY` to run live)
- [x] Phase 7: Docs (`README.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `.env.example`)
- [x] Phase 8: Extras (SSE tracking, `"your usual?"` preference memory, English-only Genie, browser voice I/O, IST time/weather suggestions, group orders with combined safety rules, `/orders` order history page, 10-at-a-time dish pagination, Order Preview/Confirm/Confirmed cards) (`tests/phase8-extras.test.ts`, `tests/genie-updates.test.ts`)

## Verification Pending External Credentials
- Live `npm run eval` (requires `GEMINI_API_KEY`)
- Live MCP Inspector manual walkthrough
- Production deploy to Vercel + Neon (`DATABASE_URL`, `SESSION_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`)
