# Twiggy Genie — India AI Open Round 2

Editorial food-commerce web app, stateless Streamable HTTP **MCP server** (exact 8 tools), transactional **PostgreSQL** guardrail layer, **Gemini (`gemini-3.5-flash-lite`)** Genie ordering agent (English + Hinglish + Voice), live **SSE** order tracker, collaborative **Group Orders** with per-person diet/allergen checks and host checkout, and a **55-case evaluation harness** (40 dataset intents + 15 adversarial traps).

## Live Deployment (Single-Service)

Everything runs under **one HTTPS origin** on Render (`frontend/dist` + `/api` + `/mcp` + `/health`) — zero CORS mismatches, no static-site rewrite rules needed (`/group/:shareCode` handled by Express SPA fallback), and no dual cold starts.

| Service | URL |
| :--- | :--- |
| **Live Web App (Frontend + API)** | https://twiggy-genie-1tbq.onrender.com |
| **Health Check** | https://twiggy-genie-1tbq.onrender.com/health |
| **Eval Token Endpoint** | `POST https://twiggy-genie-1tbq.onrender.com/api/eval/token` |
| **Remote MCP Server** | `POST https://twiggy-genie-1tbq.onrender.com/mcp` |
| **GitHub Repository** | https://github.com/Aadhithyan-123/twiggy-genie |

*Hosted on Render (single Node Web Service) + Neon PostgreSQL (Singapore). Free-tier Render instances may take ~30–50 seconds to wake on the very first cold request.*

## Required Grader Contract

1. **`POST /api/eval/token`** accepting `{"diet":"veg"|"jain"|"eggetarian"|"nonveg","allergens":string[],"city":string,"budget":number}` creates a fresh isolated user in Postgres with a hashed session token and returns `{"token":"<bearer_token>"}`.
2. **Remote Streamable HTTP MCP server at `/mcp`** requiring `Authorization: Bearer <token>` (`401` on missing/invalid/expired/revoked), validating `Origin` headers (`403` on untrusted origins), and running statelessly per request scoped strictly to `user_id`.
3. **Exact 8 MCP tools** (Zod-typed, recoverable `{ isError: true }` on domain rejections):
   `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Quick Verification Against Live Deployment

### 1. Check health, SPA fallback, and `/mcp` auth/origin gates
```zsh
URL="[https://twiggy-genie-1tbq.onrender.com](https://twiggy-genie-1tbq.onrender.com)"
curl -sS "$URL/health"
curl -sS -o /dev/null -w "Home HTTP: %{http_code}\n" "$URL/"
curl -sS -o /dev/null -w "Group SPA HTTP: %{http_code}\n" "$URL/group/TEST123"
curl -sS -o /dev/null -w "MCP no-auth HTTP: %{http_code}\n" -X POST "$URL/mcp" -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
curl -sS -o /dev/null -w "MCP bad-origin HTTP: %{http_code}\n" -X POST "$URL/mcp" -H "Origin: [https://evil.example](https://evil.example)" -H "Content-Type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```
Expected: `{"ok":true,"service":"twiggy-genie-backend","mcp":"/mcp"}`, `Home HTTP: 200`, `Group SPA HTTP: 200`, `MCP no-auth HTTP: 401`, `MCP bad-origin HTTP: 403`.

### 2. Mint an isolated eval Bearer token
```zsh
curl -sS -X POST [https://twiggy-genie-1tbq.onrender.com/api/eval/token](https://twiggy-genie-1tbq.onrender.com/api/eval/token) \
  -H "Content-Type: application/json" \
  -d '{"diet":"jain","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

### 3. Connect MCP clients (`/mcp`)
- **MCP Inspector:** Run `npx @modelcontextprotocol/inspector`, choose **Streamable HTTP**, URL `https://twiggy-genie-1tbq.onrender.com/mcp`, and add header `Authorization: Bearer <TOKEN>`.
- **Claude Desktop / Cursor (`mcp.json`):**
  ```json
  {
    "mcpServers": {
      "twiggy-genie": {
        "url": "[https://twiggy-genie-1tbq.onrender.com/mcp](https://twiggy-genie-1tbq.onrender.com/mcp)",
        "headers": {
          "Authorization": "Bearer <TOKEN>"
        }
      }
    }
  }
  ```

## Single-Service Render Settings (`render.yaml`)

| Setting | Value |
| :--- | :--- |
| **Root Directory** | *(leave blank)* |
| **Runtime** | `Node` |
| **Build Command** | `npm --prefix frontend install --include=dev && npm --prefix frontend run build && npm --prefix backend install --include=dev && npm --prefix backend run build` |
| **Start Command** | `npm --prefix backend run start` |
| **Health Check Path** | `/health` |

- `RENDER_EXTERNAL_URL` (injected by Render, trailing slash stripped) is automatically added to both `CORS_ORIGINS` and `MCP_ALLOWED_ORIGINS`.
- The frontend API helper uses `VITE_API_BASE` only if explicitly set, `""` (same-origin relative URLs) in deployed production, and `http://127.0.0.1:3001` only on `localhost`/`127.0.0.1`.

## Local Quick Start (macOS)

### 1. Copy dataset files
Place `restaurants.json`, `dishes.json`, and `intents.json` from `twiggy_genie_v1.zip` into `./data/`.

### 2. One-command launch (`./start.sh`)
```zsh
cd ~/Downloads/twiggy-genie
GEMINI_API_KEY="YOUR_GEMINI_API_KEY" ./start.sh
```
`start.sh` creates the dedicated `twiggy_genie` PostgreSQL database if missing, generates random `JWT_SECRET` and `CONFIRMATION_HMAC_SECRET` values, applies `backend/db/schema.sql`, seeds the dataset when `data/*.json` are present, and starts both backend (`:3001`) and frontend (`:5173`).

### 3. Manual Setup
- **Backend (API + `/mcp`):** Copy `.env.example` to `backend/.env`, fill `DATABASE_URL`, `JWT_SECRET`, `CONFIRMATION_HMAC_SECRET`, and `GEMINI_API_KEY`, then run `npm install`, `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql`, `npm run db:seed`, and `npm run dev` inside `backend/`.
- **Frontend:** Run `npm install` and `npm run dev` inside `frontend/`. Open `http://localhost:5173`.
- Expected seed output: `{"status":"seeded","restaurants":120,"dishes":3000,"flagged_injections":8,"closed_restaurants":9}`.

## Feature Matrix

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
| B1 | Voice ordering (Web Speech API in & out, `en-IN`, adaptive barge-in) | `GenieChat.tsx` (`SpeechRecognition` + `speechSynthesis`) |
| B2 | Hinglish understanding | System instructions & quick prompts in `agent.ts` |
| B3 | Group orders (`/group/:shareCode`, per-person checks, host checkout) | `backend/src/services/groups.ts`, `routes/groups.ts`, `GroupOrderView.tsx` |
| B4 | Time-of-day & live weather suggestions | `backend/src/routes/context.ts` (Open-Meteo + optional OpenWeather backup) |

## Test & Evaluation Results

All test suites pass:
- **Unit tests (`npm run test:unit`):** **7 / 7 passed**
- **Integration tests (`npm run test:integration`):** **8 / 8 passed**
- **Live MCP smoke test (`npm run test:mcp` against Render + Neon):** **13 / 13 passed**

### 1. Live Deployed Cloud — Adversarial MCP Traps (`eval/run_eval.ts`)
```zsh
cd ~/Downloads/twiggy-genie/eval
npm install
API_BASE_URL=[https://twiggy-genie-1tbq.onrender.com](https://twiggy-genie-1tbq.onrender.com) npx tsx run_eval.ts
```

Verified live against Render + Neon PostgreSQL:

| Metric | Value |
| :--- | ---: |
| Total cases (intents + traps) | 15 (0 + 15) |
| Task success rate | 100% |
| Constraint violation rate | 0% |
| Avg tool calls / task | 2.13 |
| Avg / p95 latency | 333ms / 858ms |
| Estimated token cost | $0.0000 (₹0.00) |

### 2. Local Full Evaluation — 40 Intents + 15 Adversarial Traps (`gemini-3.5-flash-lite`)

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
- **Eval failures & fixes:** Root causes and fixes are tracked in `eval/FAILURE_ANALYSIS.md` — including `spice_level: 0` in the seed schema, Intent `#6` `R007` name mismatch, Gemini 3 `thoughtSignature` preservation, `functionResponse` object wrapping, CORS `403` `FORBIDDEN_ORIGIN` handling, and empty-cart clarification questions.
- **Architecture:** See `ARCHITECTURE.md` for the system flowchart, PostgreSQL ERD, and `<untrusted_merchant_data>` XML isolation design.

## AI Usage Log

- **Architecture & Scaffolding:** Used Gemini to design the 8-tool MCP contract, PostgreSQL transactional confirmation model, React/Vite UI, and evaluation harness.
- **Debugging & Hardening:** Fixed runtime issues caught during live testing (`gemini-3.5-flash-lite` retry/backoff, `functionResponse` protobuf list rejection, Gemini 3 `thought_signature` preservation, bare `"cancel"` and short UUID prefix resolution, Live Voice pause/connector-tail detection and adaptive barge-in, CORS `403` handling, single-service Express static + SPA fallback deployment on Render, and `scrypt` + Postgres hashed session auth).
- **Verification:** Verified locally and on live Render + Neon PostgreSQL deployments (`test:unit` 7/7, `test:integration` 8/8, live `test:mcp` 13/13, live adversarial traps 15/15, full local eval 55/55, MCP Inspector v1.0.10 connected with all 8 tools).
