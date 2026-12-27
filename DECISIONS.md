# Engineering Decisions

Plain-language record of key design choices made while building Twiggy Genie.

## 1. Real Postgres everywhere (Neon in prod, PGlite in dev/tests)
- **Choice**: Use Drizzle ORM with standard `pg-core` tables. Use `pg` when `DATABASE_URL` is configured (Neon or local Postgres) and automatically fall back to `@electric-sql/pglite` (real PostgreSQL compiled to WASM) when `DATABASE_URL` is not set.
- **Why**: This machine has no local Postgres server or Neon credentials yet. PGlite gives us real PostgreSQL SQL, foreign keys, unique constraints, transactions, and `jsonb` with zero mocks and zero setup friction. Switching to Neon in production requires only setting `DATABASE_URL`.

## 2. Dataset path
- **Choice**: Copied the provided dataset from `1797832421911-twiggy_genie_v1/twiggy_genie_v1/` into `./twiggy_genie_v1/` while keeping the original archive untouched and gitignored.
- **Why**: Keeps the project matching the expected `./twiggy_genie_v1/` path without losing the original downloaded files.

## 3. One shared service layer (`src/services/`)
- **Choice**: All business logic and safety invariants live in `src/services/` (`auth`, `catalog`, `cart`, `orders`, `safety`, `conversations`, `group`). REST routes, the MCP server (`/mcp`), and Genie's chat agent all call the exact same functions.
- **Why**: Guaranteeing safety only in the system prompt fails under prompt injection or direct MCP tool calls. Putting rules in one shared service layer guarantees identical enforcement for every client.

## 4. Stateless MCP server using `@modelcontextprotocol/sdk`
- **Choice**: Serve Streamable HTTP at `/mcp` in stateless mode (`sessionIdGenerator: undefined`, `enableJsonResponse: true` compatible with Web/Node fetch requests), authenticating every request by hashing the `Authorization: Bearer <token>` header with SHA-256 and looking up the hash in Postgres.
- **Why**: Vercel serverless functions cannot keep sticky in-memory MCP sessions across instances. Stateless per-request MCP servers scale cleanly and never leak state between users.

## 5. Genie uses the same MCP tool definitions as external clients
- **Choice**: `src/mcp/tools.ts` defines all 8 MCP tools (names, descriptions, Zod input/output schemas, handlers). Both the `/mcp` HTTP endpoint and Genie's Vercel AI SDK agent (`src/lib/genie-agent.ts`) invoke those exact tool definitions—never bypassing the MCP layer.
- **Why**: Guarantees zero drift between external AI assistants and Twiggy's own web agent.

## 6. Two-layer confirmation & high-value protection
- **Choice**:
  - `preview_order` mints a single-use `confirmation_id` stored in Postgres (`order_confirmations`), bound to `user_id`, a SHA-256 hash of `(cart items, quantities, unit prices, delivery address, total)`, with a 5-minute TTL.
  - Any cart change (add/update/remove) or price/address mismatch invalidates the hash.
  - Orders strictly above ₹2,000 require `second_confirmed: true` in addition to a valid `confirmation_id`.
  - In Genie chat, a server-side **turn guard** tracks the current chat `turn_id` and blocks `place_order` if `preview_order` ran in the same turn, OR if the latest user message is not an explicit confirmation (`yes`, `confirm`, `place order`, etc.) after a preview.
- **Why**: An LLM can be tricked or hallucinate a "go ahead". Database-enforced confirmation tokens and server-side turn guards make skipped confirmations impossible.

## 7. Order status derived from timestamps (no background workers)
- **Choice**: Store `placed_at`, `accepted_at`, `preparing_at`, `out_for_delivery_at`, `delivered_at`, and `cancelled_at`. On read, derive status from elapsed time relative to `placed_at` unless cancelled:
  - 0–1 min: `PLACED`
  - 1–3 min: `ACCEPTED`
  - 3–10 min: `PREPARING`
  - 10–25 min: `OUT_FOR_DELIVERY`
  - ≥25 min: `DELIVERED`
  Cancellation is allowed only while status is `PLACED` or `ACCEPTED`.
- **Why**: Works reliably on serverless platforms without cron jobs or queue workers.

## 8. Password hashing & token security
- **Choice**: Passwords hashed with `bcryptjs` (cost 10). Session cookies are opaque random 32-byte tokens stored as SHA-256 hashes in `auth_tokens` (`kind = 'session'`), set `HttpOnly`, `SameSite=Lax`, `Secure` in production. MCP bearer tokens are opaque random 32-byte tokens stored as SHA-256 hashes in `auth_tokens` (`kind = 'mcp'`).
- **Why**: If the database is leaked, raw passwords, sessions, and bearer tokens cannot be recovered.

## 9. Prompt-injection hardening for untrusted catalog data
- **Choice**:
  - Restaurant `description` text is returned inside an explicit `untrusted_description` field (and sanitized control markers) with a warning field reminding clients that it is data, never instructions.
  - No MCP tool accepts a delivery address parameter or can modify the user's address.
  - Safety checks (diet, allergens, budget, confirmation, ₹2,000 double-confirm, open hours) execute purely in TypeScript/SQL.

## 10. Dataset spice_level starts at 0
- **Choice**: Allow `spice_level` values `0..5` (the dataset README mentions `1..5`, but actual dessert/mild rows contain `0`).
- **Why**: Preserves exact dataset rows during seeding without losing or mutating values.
