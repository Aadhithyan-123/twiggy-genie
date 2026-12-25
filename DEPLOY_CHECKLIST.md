# Production Deploy & Uptime Checklist (Through Jan 31, 2027)

## 1. Database — Neon or Supabase (PostgreSQL)
1. Create a PostgreSQL 16 project (Neon Free/Launch or Supabase Free — note Supabase pauses after 7 days of inactivity, so Neon or a weekly `/health` ping keeps uptime green through **Jan 31, 2027**).
2. Copy the pooled/direct connection string (`DATABASE_URL` with `?sslmode=require`).
3. Apply schema and seed once from your macOS terminal:
   ```bash
   export DATABASE_URL="postgresql://..."
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/db/schema.sql
   cd backend && npm install && npm run db:seed
   ```
4. Verify counts: `120` restaurants, `3000` dishes, `8` flagged injections, `9` closed.

## 2. Backend + `/mcp` — Render or Railway
1. Root directory: `backend`
2. Build command: `npm install && npm run build`
3. Start command: `npm start`
4. Environment variables:
   - `NODE_ENV=production`
   - `PORT=3001` (or platform-injected `PORT`)
   - `DATABASE_URL=<Neon/Supabase URL>`
   - `JWT_SECRET=<openssl rand -hex 32>`
   - `GEMINI_API_KEY=<your key>`
   - `GEMINI_MODEL=gemini-3.5-flash-lite`
   - `CORS_ORIGINS=https://<your-vercel-app>.vercel.app`
   - `MCP_ALLOWED_ORIGINS=https://<your-vercel-app>.vercel.app,https://<your-backend>.onrender.com`
   - `CONFIRMATION_TTL_SECONDS=300`
   - `RECONFIRM_THRESHOLD_INR=2000`
   - `SSE_STEP_INTERVAL_MS=2500`
5. **SSE Buffering:** All SSE routes already emit `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`. Do not enable response compression middleware over `/api/orders/:id/stream` or `/api/chat`.
6. **Health Check:** Set platform health check path to `/health`.

## 3. Frontend — Vercel
1. Root directory: `frontend`
2. Framework preset: `Vite`
3. Build command: `npm run build`, Output directory: `dist`
4. Environment variable:
   - `VITE_API_BASE_URL=https://<your-backend-domain>`
5. Add `vercel.json` rewrite for SPA deep links (`/group/:shareCode`):
   ```json
   {
     "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
   }
   ```

## 4. Live Incognito Smoke Tests
```bash
BACKEND="https://<your-backend-domain>"

# 1. Health check
curl -fsS "$BACKEND/health"

# 2. Mint isolated eval user
TOKEN=$(curl -fsS -X POST "$BACKEND/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{"diet":"jain","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).token)")

# 3. Verify /mcp returns 401 without token and exact 8 tools with token
curl -i -sS -X POST "$BACKEND/mcp" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
curl -fsS -X POST "$BACKEND/mcp" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```
Then open `https://<your-vercel-app>.vercel.app` in an **incognito window**, launch an isolated session, chat with Genie, preview → place order, watch SSE reach `DELIVERED`, and test `/group/<shareCode>` across two windows.
