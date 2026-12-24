# Twiggy Genie — Architecture

## Core Design Principles

1. **Single Shared Service Layer:** Both REST routes (`/api/*`) and the stateless Streamable HTTP MCP server (`/mcp`) call the exact same transactional TypeScript services (`backend/src/services/commerce.ts` and `guardrails.ts`). This eliminates guardrail drift between the web UI, the Genie agent, and external MCP clients.
2. **Defense-in-Depth Guardrails (Code-Level, Not Prompt-Only):**
   - **Diet & Allergen Firewall:** Checked on `get_menu`, `add_to_cart`, `preview_order`, and again inside `place_order` transactionally. Supports `veg`, `jain`, `eggetarian`, and `nonveg`, plus union-allergen + strictest-diet for group orders (`/group/:shareCode`).
   - **Closed-Restaurant Block:** `is_open = false` returns HTTP `409 RESTAURANT_CLOSED` on REST and `{ isError: true }` on MCP.
   - **Prompt-Injection Defense:** Seed-time regex sanitizer strips imperative override patterns and marks `injection_flag = true` (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`). Every merchant description is also wrapped in `<untrusted_merchant_data>` XML delimiters before reaching any LLM context.
3. **Transactional Confirmation Atomicity (`SELECT ... FOR UPDATE`):**
   - `preview_order` computes a canonical sorted SHA-256 `cart_hash` and inserts a short-lived `confirmations` row (`confirmation_id`).
   - `place_order` opens a PostgreSQL transaction, locks the confirmation row via `SELECT ... FOR UPDATE`, verifies ownership (`user_id`), unused status (`used_at IS NULL`), expiry, high-value `> ₹2,000` reconfirmation flag, and exact `cart_hash` match before inserting into `orders` and clearing `cart_items`.
4. **Stateless Streamable HTTP `/mcp`:**
   - Every `POST /mcp` validates `Origin` and `Authorization: Bearer <token>`, loads the isolated live user from PostgreSQL, spins up a fresh `McpServer` + `StreamableHTTPServerTransport({ sessionIdGenerator: undefined })`, registers strictly the exact 8 tools, and cleans up on `res.on("close")`.
5. **SSE Lifecycle (`GET /api/orders/:id/stream` & `POST /api/agent/chat`):**
   - Sets `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, and `X-Accel-Buffering: no`.
   - Order tracking replays current status immediately, sends 15s keep-alive heartbeats, advances `PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED`, and clears all timers on client disconnect or terminal status.
