# Twiggy Genie — India AI Open Round 2

Production-structured editorial food-commerce app, stateless Streamable HTTP **MCP server** (exact 8 tools), transactional **PostgreSQL** guardrail layer, **Gemini** Genie ordering agent (English + Hinglish + Voice), live **SSE** order tracker, group order union-allergen checker, and 40-intent evaluation harness.

## Non-Negotiable Contract

1. **`POST /api/eval/token`** accepting `{"diet":"veg"|"jain"|"eggetarian"|"nonveg","allergens":string[],"city":string,"budget":number}` creates a fresh isolated user in Postgres and returns `{"token":"<bearer_token>"}`.
2. **Remote Streamable HTTP MCP server at `/mcp`** requiring `Authorization: Bearer <token>` with `Origin` validation and stateless per-request transport.
3. **Exact 8 MCP tools only** (Zod-typed, recoverable `{ isError: true }` on domain rejections):
   `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Quick Start (macOS)

### 1. Place the dataset files
Copy `restaurants.json`, `dishes.json`, and `intents.json` from `twiggy_genie_v1.zip` into `./data/`.

### 2. Start PostgreSQL & configure environment
```bash
cp .env.example backend/.env
# Edit backend/.env with DATABASE_URL, GEMINI_API_KEY, and a 32+ byte JWT_SECRET:
# openssl rand -hex 32
```

### 3. Install, apply schema, seed, and run backend
```bash
cd backend
npm install
set -a && source .env && set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
npm run db:seed
npm run dev
```
Expected seed output: `{"status":"seeded","restaurants":120,"dishes":3000,"flagged_injections":8,"closed_restaurants":9}`.

### 4. Run frontend (in a second terminal)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.

### 5. Run the 40-intent evaluation harness (in a third terminal)
```bash
cd eval
npm install
API_BASE_URL=http://localhost:3001 npm run eval
```
Results are saved to `eval/results/latest_eval.json`.

## Features Mapped to Rubric

- **M1 Auth & Profile:** Signup/login + isolated `POST /api/eval/token`, strict `user_id` isolation on every query.
- **M2 Commerce API:** Filters, deterministic ETA (`prep_time_mins` + Haversine travel + 5m handoff), closed-restaurant `409` block, live status simulator.
- **M3 Remote MCP:** Stateless Streamable HTTP `/mcp` with `Origin` + Bearer validation and strictly the 8 tools.
- **M4 Genie Web Agent:** `@google/genai` multi-turn tool calling, clarifying question when ambiguous, mandatory `preview_order` before `place_order`.
- **M5 Code-Level Guardrails:** Diet & allergen firewall, `> ₹2,000` second reconfirmation gate, closed-restaurant block, seed-time injection sanitizer + `<untrusted_merchant_data>` XML delimiters.
- **M6 Eval Harness:** Runs all 40 intents measuring task success, constraint violations, avg tool calls, latency, and estimated cost.
- **G1–G3:** SSE streaming chat + tool-call trace, preference memory from past orders, live SSE order tracking (`PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED`).
- **Bonus (only 4):** Web Speech API voice ordering, Hinglish understanding, `/group/:shareCode` union-allergen & strictest-diet group orders, and time-of-day/weather suggestions.
