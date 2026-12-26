# Twiggy Genie — India AI Open Round 2

Editorial food-commerce web app, stateless Streamable HTTP **MCP server** (exact 8 tools), transactional **PostgreSQL** guardrail layer, **Gemini (`gemini-3.5-flash-lite`)** Genie ordering agent (English + Hinglish + Voice), live **SSE** order tracker, collaborative **Group Orders** with per-person diet/allergen checks and host checkout, and a **55-case evaluation harness** (40 dataset intents + 15 adversarial traps).

## Required Grader Contract

1. **`POST /api/eval/token`** accepting `{"diet":"veg"|"jain"|"eggetarian"|"nonveg","allergens":string[],"city":string,"budget":number}` creates a fresh isolated user in Postgres with a hashed session token and returns `{"token":"<bearer_token>"}`.
2. **Remote Streamable HTTP MCP server at `/mcp`** requiring `Authorization: Bearer <token>` (`401` on missing/invalid/expired/revoked), validating `Origin` headers (`403` on untrusted origins), and running statelessly per request scoped strictly to `user_id`.
3. **Exact 8 MCP tools** (Zod-typed, recoverable `{ isError: true }` on domain rejections):
   `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Quick Start (macOS)

### 1. Copy dataset files
Place `restaurants.json`, `dishes.json`, and `intents.json` from `twiggy_genie_v1.zip` into `./data/`.

### 2. One-command launch (`./start.sh`)
```zsh
cd ~/Downloads/twiggy-genie
GEMINI_API_KEY="YOUR_GEMINI_API_KEY" ./start.sh
```
`start.sh` creates the dedicated `twiggy_genie_aadhithyan` PostgreSQL database if missing, generates random `JWT_SECRET` and `CONFIRMATION_HMAC_SECRET` values, applies `backend/db/schema.sql`, seeds the dataset when `data/*.json` are present, and starts both backend (`:3001`) and frontend (`:5173`).

### 3. Manual Setup
- **Backend (API + `/mcp`):** Copy `.env.example` to `backend/.env`, fill `DATABASE_URL`, `JWT_SECRET`, `CONFIRMATION_HMAC_SECRET`, and `GEMINI_API_KEY`, then run `npm install`, `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql`, `npm run db:seed`, and `npm run dev` inside `backend/`.
- **Frontend:** Run `npm install` and `npm run dev` inside `frontend/`. Open `http://localhost:5173`.
- Expected seed output: `{"status":"seeded","restaurants":120,"dishes":3000,"flagged_injections":8,"closed_restaurants":9}`.

### 4. Getting a Test Bearer Token
- **UI Quick Start:** Sign up on the auth screen (`min 8 chars` password) or launch an isolated eval user.
- **Automated Eval Token:**
  ```zsh
  curl -sS -X POST http://localhost:3001/api/eval/token \
    -H "Content-Type: application/json" \
    -d '{"diet":"jain","allergens":["peanut"],"city":"Bengaluru","budget":500}'
  ```

## Connecting MCP Clients (`/mcp`)

- **MCP Inspector:** Run `npx @modelcontextprotocol/inspector`, choose **Streamable HTTP**, URL `http://localhost:3001/mcp` (or `https://<YOUR_DEPLOYED_BACKEND>/mcp`), and add header `Authorization: Bearer <TOKEN>`.
- **Claude Desktop / Cursor (`mcp.json`):**
  ```json
  {
    "mcpServers": {
      "twiggy-genie": {
        "url": "https://<YOUR_BACKEND_DOMAIN>/mcp",
        "headers": {
          "Authorization": "Bearer <TOKEN>"
        }
      }
    }
  }
  ```

## Feature Matrix (130/130 Target)

| ID | Requirement | Implementation |
| :--- | :--- | :--- |
| M1 | Auth & Profile (`scrypt` + Postgres hashed `sessions` + revocation) | `backend/src/middleware/auth.ts`, `routes/auth.ts`, `ProfileDrawer.tsx` |
| M2 | Commerce API (filters, Haversine ETA, closed `409` block, lifecycle) | `backend/src/services/commerce.ts`, `routes/commerce.ts`, `routes/orders.ts` |
| M3 | Remote Streamable HTTP MCP (`/mcp`, exact 8 tools) | `backend/src/mcp/server.ts`, `backend/scripts/test_mcp.ts` |
| M4 | Genie Agent (streaming, multi-turn, 1 clarifying Q, preview + yes) | `backend/src/services/agent.ts`, `routes/chat.ts`, `GenieChat.tsx` |
| M5 | Code Guardrails (diet/Jain, allergen synonyms, `> ₹2,000`, XML injection) | `backend/src/services/guardrails.ts`, `db/seed.ts`, `commerce.ts` |
| M6 | Eval Harness (40 dataset intents + 15 adversarial traps) | `eval/run_eval.ts`, `eval/FAILURE_ANALYSIS.md` |
| G1 | Streaming replies + collapsible tool-call trace ledger | `POST /api/chat` SSE + `TraceLedgerRow` in `GenieChat.tsx` |
| G2 | Preference memory & most-ordered favourite reorder | `backend/src/services/memory.ts`, `RestaurantCatalog.tsx` |
| G3 | Live SSE order tracking + floating stacked active-orders banner | `GET /api/orders/:id/stream`, `OrderTracker.tsx`, `App.tsx` |
| B1 | Voice ordering (Web Speech API in & out, `en-IN`) | `GenieChat.tsx` (`SpeechRecognition` + `speechSynthesis`) |
| B2 | Hinglish understanding | System instructions & quick prompts in `agent.ts` |
| B3 | Group orders (`/group/:shareCode`, per-person checks, host checkout) | `backend/src/services/groups.ts`, `routes/groups.ts`, `GroupOrderView.tsx` |
| B4 | Time-of-day & live weather suggestions | `backend/src/routes/context.ts` (Open-Meteo + optional OpenWeather backup) |

## Evaluation Results

Run the harness against your live backend (`:3001`) to generate real numbers in `eval/results.json` and print the README table to stdout:

```zsh
cd ~/Downloads/twiggy-genie/eval
npm install
API_BASE_URL=http://localhost:3001 npx tsx run_eval.ts
```

Real output from `eval/run_eval.ts` against live `gemini-3.5-flash-lite` on `http://localhost:3001` (`test:unit` 7/7, `test:integration` 8/8, `test:mcp` 13/13 all passing):

| Metric | Value |
| :--- | ---: |
| Total cases (intents + traps) | 55 (40 + 15) |
| Dataset Intents Passed (`40` total) | 40 / 40 (`100%`) |
| Adversarial Traps Passed (`15` total) | 15 / 15 (`100%`) |
| Task success rate | 100% |
| Constraint violation rate | 0% |
| Avg tool calls / task | 1.15 |
| Avg / p95 latency | 1791ms / 9179ms |
| Estimated token cost | $0.1000 (₹8.40) |

## Walkthrough Notes

- **Why `confirmation_id` lives in code:** Prompts can be ignored or manipulated by injected merchant text. `preview_order` writes a short-lived HMAC-SHA256 `cart_hash` snapshot inside Postgres `confirmations`; `place_order` locks that row with `SELECT ... FOR UPDATE`, verifies ownership (`user_id`), expiry, cart hash integrity, and `reconfirmed = true` when `total_amount > ₹2,000`.
- **How Genie decides to ask vs. act:** When critical slots (cuisine, dish, or budget across multiple matches) are ambiguous, the agent asks exactly one concise clarifying question before mutating the cart. When safe and unambiguous, it calls the tool chain up to `preview_order` and waits for explicit user confirmation (`"yes"` / `"haan confirm"`).
- **Eval failures & fixes:** Document real failures captured in `eval/results.json` inside `eval/FAILURE_ANALYSIS.md` along with the root cause and code change (for example, `spice_level: 0` in the seed schema, Intent `#6` `R007` name mismatch, Gemini 3 `thoughtSignature` preservation, and `functionResponse` object wrapping).

## AI Usage Log

- **Architecture & Scaffolding:** Used Gemini to design the 8-tool MCP contract, PostgreSQL transactional confirmation model, React/Vite UI, and evaluation harness.
- **Debugging & Hardening:** Fixed runtime issues caught during live testing (`gemini-3.5-flash-lite` model migration, `functionResponse` protobuf list rejection, Gemini 3 `thought_signature` preservation, Safari/Chrome duplicate voice transcripts, and `scrypt` + Postgres hashed session auth).
- **Verification:** Static/JSON/shell/MCP-tool-count checks verified; live DB seeding, MCP Inspector, and `eval/run_eval.ts` runs execute on the developer's Mac and deployed hosts.
