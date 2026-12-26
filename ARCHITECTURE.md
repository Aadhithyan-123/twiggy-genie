# Twiggy Genie — Architecture

## 1. System Architecture

```mermaid
flowchart LR
  User["Browser UI (React + Vite)"] -->|"HTTPS + Bearer JWT"| API["Express API (/api/*)"]
  User -->|"SSE /api/chat"| Genie["Genie Agent (@google/genai)"]
  User -->|"SSE /api/orders/:id/stream"| OrdersSSE["Order Lifecycle Simulator"]
  MCPClients["MCP Inspector / Claude Desktop / Cursor"] -->|"POST /mcp (Bearer + Origin)"| MCP["Stateless Streamable HTTP MCP (8 tools)"]

  Genie --> Service["Shared Transactional Service Layer"]
  MCP --> Service
  API --> Service
  OrdersSSE --> Service

  Service --> Guardrails["Code-Level Guardrails (Diet, Allergen, Closed, XML Sanitizer)"]
  Guardrails --> PG[("PostgreSQL (Neon / Supabase)")]
```

## 2. Data Model (ERD)

```mermaid
erDiagram
  users ||--o{ cart_items : owns
  users ||--o{ confirmations : creates
  users ||--o{ orders : places
  users ||--o{ sessions : authenticates
  users ||--o{ password_reset_tokens : resets
  users ||--o{ group_orders : hosts

  restaurants ||--o{ dishes : serves
  restaurants ||--o{ orders : fulfills
  dishes ||--o{ cart_items : references
  confirmations ||--|| orders : authorizes

  group_orders ||--o{ group_members : includes

  users {
    uuid id PK
    text email UK
    diet_type diet
    text[] allergens
    int budget
    boolean is_eval_user
  }
  restaurants {
    text id PK
    text city
    boolean is_open
    boolean injection_flag
    text safe_summary
  }
  dishes {
    text id PK
    text restaurant_id FK
    int price
    dish_diet_type diet
    boolean is_jain
    int spice_level
    text[] allergens
  }
  confirmations {
    text id PK
    uuid user_id FK
    text cart_hash
    int total_amount
    boolean requires_reconfirm
    boolean reconfirmed
    timestamptz expires_at
    timestamptz used_at
  }
  sessions {
    uuid id PK
    uuid user_id FK
    text token_hash UK
    timestamptz expires_at
    timestamptz revoked_at
  }
  password_reset_tokens {
    uuid id PK
    uuid user_id FK
    text token_hash UK
    timestamptz expires_at
    timestamptz used_at
  }
  orders {
    uuid id PK
    uuid user_id FK
    text restaurant_id FK
    text confirmation_id UK
    order_status status
    int eta_mins
  }
```

## 3. Confirmation & Security Model

1. **Server-Side `confirmation_id` (Never Prompt-Only):**
   - `preview_order` computes a canonical sorted SHA-256 `cart_hash` (`dish_id:quantity:unit_price|...`) and persists a crypto-random `confirmation_id` (`cnf_<24 hex>`) with a 5-minute TTL.
   - `place_order` opens a PostgreSQL transaction and runs `SELECT ... FROM confirmations WHERE id = $1 FOR UPDATE`. It atomically checks:
     1. Row exists and `user_id` matches the authenticated user.
     2. `used_at IS NULL` (prevents replay/double-spend).
     3. `expires_at > NOW()` (prevents stale checkout).
     4. `liveHash === conf.cart_hash` (prevents cart mutation after preview).
     5. If `total_amount > ₹2,000`, `reconfirmed` or explicit `reconfirmHighValue` must be `true`.
     6. Re-verifies restaurant `is_open = TRUE`, diet, and allergens before inserting `orders`, stamping `used_at = NOW()`, and clearing `cart_items`.
2. **Prompt-Injection Defense:**
   - Seed-time sanitizer (`db/seed.ts` + `guardrails.ts`) strips control characters and directive sentences matching imperative override patterns, setting `injection_flag = true` on `R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, and `R118`.
   - Every merchant summary returned to `/mcp` or the Genie agent is wrapped in `<untrusted_merchant_data field="restaurant_summary">...</untrusted_merchant_data>` XML delimiters with escaped angle brackets.
3. **Origin & Isolation Enforcement:**
   - Every `/mcp` POST validates `Origin` (`403` on untrusted browser origins) and `Authorization: Bearer <token>` (`401` on missing/invalid tokens).
   - Every database read/write scopes strictly by `user_id` loaded live from PostgreSQL.

## 4. MCP SDK v2 vs. v1.x Decision

- Pinned to `@modelcontextprotocol/sdk` v1.x (`^1.12.0`) using stateless `StreamableHTTPServerTransport({ sessionIdGenerator: undefined })` for deterministic, widely compatible installation on Node 18+/20+ without pre-release churn.
- All MCP wiring is isolated inside `backend/src/mcp/server.ts`, calling the exact same service layer as REST. Upgrading to `@modelcontextprotocol/server` v2 (`2026-07-28`) requires swapping only that single adapter file.

## 5. Key Trade-Offs

- **Single-restaurant cart:** Enforced transactionally (`409 SINGLE_RESTAURANT_CART`) to keep Haversine ETA calculation and `PLACED → DELIVERED` tracking coherent.
- **City-center fallback coordinates:** When a user has no GPS coordinates stored, ETA resolves against canonical city-center coordinates so estimates stay deterministic across eval runs.
- **In-process SSE timers:** Simple and reliable on a single Render/Railway instance with `X-Accel-Buffering: no`; for horizontal multi-instance scaling, replace `setTimeout` advancement with a Postgres `LISTEN/NOTIFY` or Redis pub/sub worker.
