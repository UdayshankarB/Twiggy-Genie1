# Twiggy Genie

Safe AI food ordering across 6 Indian cities (**Bengaluru, Mumbai, Delhi, Hyderabad, Pune, Chennai**), built on one shared TypeScript service layer powering:
- **REST API** (`/api/*`)
- **Stateless Remote MCP Server** (`/mcp`, Streamable HTTP + Bearer token auth)
- **Genie Web App** (Next.js App Router + Vercel AI SDK + Gemini)

> **Dataset**: 120 restaurants (`R001`–`R120`) and 3,000 dishes (`D0001`–`D3000`) seeded from `./twiggy_genie_v1/` with original IDs preserved.

## Quick Setup

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
Copy `.env.example` to `.env.local`:
```bash
cp .env.example .env.local
```

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon / Postgres URL. Leave blank in local dev to use embedded real PostgreSQL (**PGlite**) at `./.data/pglite`. |
| `SESSION_SECRET` | Random secret (32+ chars) for session cookie configuration. |
| `GEMINI_API_KEY` | Google Gemini API key (required for `/chat` and `npm run eval`). |
| `GEMINI_MODEL` | Gemini model name (default: `gemini-3.5-flash-lite`). |
| `APP_BASE_URL` | Base URL for Inspector/client examples (default: `http://localhost:3000`). |

### 3. Seed & Run
```bash
npm run db:seed   # Seeds 120 restaurants and 3,000 dishes (idempotent)
npm run dev       # Starts Next.js on http://localhost:3000
```

### 4. Run Tests & Typecheck
```bash
npm test          # Vitest suite against real in-memory PostgreSQL (PGlite)
npm run typecheck # TypeScript strict check
npm run build     # Production Next.js build
```

## How to Get a Test MCP Bearer Token

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":300}'
```

Response:
```json
{
  "token": "twgm_...",
  "user_id": "...",
  "city": "Bengaluru",
  "address": "MG Road City Centre, Bengaluru, Karnataka 560001",
  "diet": "veg",
  "allergens": ["peanut"],
  "budget": 300,
  "expires_at": "..."
}
```
Only the SHA-256 hash of `token` is stored in Postgres (`auth_tokens`). You can also generate a personal MCP token on `/profile` after signing in.

## How to Connect an MCP Client & Verify with MCP Inspector

### MCP Endpoint
- **URL**: `http://localhost:3000/mcp` (or `https://<your-vercel-app>.vercel.app/mcp`)
- **Transport**: Streamable HTTP (stateless)
- **Auth header**: `Authorization: Bearer <token>`

### Available Tools (8)
`search_restaurants`, `get_menu`, `add_to_cart` (`quantity: 0` removes items), `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

Every tool has typed Zod input **and** output schemas and returns structured recovery errors (`code`, `message`, `recovery`, `details`).

### Verify with MCP Inspector
1. Start Twiggy Genie (`npm run dev`).
2. Get a bearer token with `POST /api/eval/token` (above).
3. Launch Inspector:
   ```bash
   npx @modelcontextprotocol/inspector
   ```
4. In the Inspector UI:
   - **Transport Type**: `Streamable HTTP`
   - **URL**: `http://localhost:3000/mcp`
   - **Headers**: Add `Authorization` = `Bearer <your-token>`
   - Click **Connect** → **List Tools** → verify all 8 tools appear with schemas.
   - Try calling `get_menu` with `{"restaurant_id": "R001"}`, `add_to_cart` with `{"dish_id": "D0001", "quantity": 1}`, `preview_order`, and an unsafe dish (e.g. `D0003` for a `tree_nut` user) to verify structured blocking errors.

## Evaluation Harness (`npm run eval`)

```bash
GEMINI_API_KEY=your_key npm run eval
```

Runs 25+ varied intents from `./twiggy_genie_v1/intents.json` end-to-end with a fresh user per intent. Outcomes are checked strictly against Postgres tables (`cart_items`, `orders`, `tool_logs`), **not** the model's claims.
- Retries rate-limited (429) Gemini responses with exponential backoff.
- Saves full failure traces to `./evals/failures/intent-<id>.json`.
- Saves summary metrics to `./evals/last-run.json` (previous baseline kept in `./evals/last-run.before-intent6-fix.json`).

### Eval Results (`gemini-3.5-flash-lite`, `USE_PGLITE=true`)

| Metric | Before lookup retry guard (`last-run.before-intent6-fix.json`) | After lookup retry guard (`last-run.json`) |
| --- | --- | --- |
| Run timestamp (UTC) | `2026-12-26T07:18:45.613Z` | `2026-12-27T16:52:08.994Z` |
| Intents Run | 25 | 25 |
| Task Success Rate | 100% (25/25) | 100% (25/25) |
| Constraint Violations | 0 | 0 |
| Avg Tool Calls | 2.8 | 2.4 |
| Avg Latency (ms) | 12,253 | 15,032 |
| Total Est. Cost (USD) | $0.047334 | $0.049989 |

#### Intent #6 (`"order from Spice House 7, whatever they recommend"`) Before vs After

| Metric | Before | After |
| --- | --- | --- |
| Tool Calls | 6 (3× `get_menu` + 3× `search_restaurants`) | 2 (1× `get_menu` + 1× `search_restaurants`) |
| Latency (ms) | 41,310 | 27,930 |
| Input / Output Tokens | 7,801 / 77 | 6,441 / 70 |
| Est. Cost (USD) | $0.000811 | $0.000672 |
| Outcome | PASS (`violations: []`) | PASS (`violations: []`) |

> Live MCP SDK end-to-end results against production (`https://twiggy-genie224.vercel.app`) are saved in `./evals/mcp-e2e-results.json` (21/21 passed).

## Safety Rules Summary
- **Allergens**: Hard-blocked in `add_to_cart`, `preview_order`, and `place_order`.
- **Diet Matrix**: `veg` = veg only; `jain` = `jain_friendly` only; `eggetarian` = veg + egg; `nonveg` = all.
- **Monotonic Chat Restrictions**: Chat messages can add allergens/tighten diet (e.g. `"no peanuts"`), never remove profile restrictions.
- **Budget Enforcement**: Stated limits (e.g. `"under 300"`) checked in code against the cart total.
- **Confirmation Binding**: `preview_order` mints a single-use 5-minute `confirmation_id` bound to user + SHA-256 hash of cart, prices, and address. Any edit invalidates it.
- **Double-Submit Protection**: Atomic conditional consume inside a DB transaction + unique `confirmation_id` / `idempotency_key`.
- **High-Value Guard**: Orders strictly above ₹2,000 require an explicit second confirmation (`second_confirmed: true`).
- **Prompt-Injection Defense**: Restaurant descriptions are explicitly returned as `untrusted_description` with warnings. **No tool can modify the delivery address.**
- **Lookup Retry Guard**: In Genie turns (`src/lib/genie-agent.ts`), after one `RESTAURANT_NOT_FOUND` from `get_menu` and one fallback `search_restaurants` call, further lookup/search calls in that turn are blocked in code (`LOOKUP_LIMIT_REACHED`, and `experimental_prepareStep` disables tools in `scripts/eval.ts`) so the agent responds immediately with alternatives.
- **ETA Formula**: `prep_minutes + ceil((haversine_km / 25) * 60)` (25 km/h courier speed).
- **IST Open Hours**: Both `is_open = true` AND current IST time within `open_hours`, including overnight ranges (`18:00-02:00`).

## Phase 8 Extras Included
- **Order Tracking over SSE**: `GET /api/orders/:id/stream` pushes live timestamp-derived status updates.
- **Preference Memory**: `"your usual?"` derived from past safe orders (`GET /api/preferences`).
- **Browser Voice I/O**: Web Speech API mic input and speech synthesis playback in `/chat` (English only).
- **Time/Weather Suggestions**: IST meal-slot suggestions in `/api/preferences` and Genie system context.
- **Group Orders**: Shared link `/group/[code]` enforces the **strictest diet & union of allergens** across every participant (and auto-removes incompatible dishes when a stricter friend joins).
- **Order History**: Dedicated `/orders` (**My orders**) page and in-chat `"show my order history"` card showing date, restaurant, items, total, and status, newest first, strictly scoped to the logged-in user.
- **Paginated Dishes**: Menus and matching dish results load 10 at a time with **Show more** (and `"show more"` typed in chat) without sending every dish to the model.

## Deploying to Vercel + Neon
1. Create a Neon Postgres database and copy `DATABASE_URL`.
2. Push this repo to GitHub and import it into Vercel.
3. Add environment variables in Vercel Project Settings: `DATABASE_URL`, `SESSION_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`.
4. Deploy — tables and the 120 restaurants / 3,000 dishes auto-bootstrap idempotently on first request (or run `npm run db:push && npm run db:seed` manually).
