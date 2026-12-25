#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:-http://localhost:3001}"
echo "=== Verifying Twiggy Genie Live Target: $BASE_URL ==="

# 1. Health check
curl -fsS "$BASE_URL/health" | grep -q '"ok":true'
echo "[PASS] GET /health"

# 2. Missing Bearer token on /mcp -> 401
STATUS_NO_AUTH=$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/mcp" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
[[ "$STATUS_NO_AUTH" == "401" ]] || { echo "[FAIL] Expected 401, got $STATUS_NO_AUTH"; exit 1; }
echo "[PASS] POST /mcp without token -> 401"

# 3. Untrusted Origin on /mcp -> 403
STATUS_BAD_ORIGIN=$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/mcp" \
  -H "Origin: https://evil.example" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
[[ "$STATUS_BAD_ORIGIN" == "403" ]] || { echo "[FAIL] Expected 403, got $STATUS_BAD_ORIGIN"; exit 1; }
echo "[PASS] POST /mcp untrusted Origin -> 403"

# 4. Mint isolated eval token
TOKEN=$(curl -fsS -X POST "$BASE_URL/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{"diet":"jain","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).token)")
[[ -n "$TOKEN" ]] || { echo "[FAIL] Empty token"; exit 1; }
echo "[PASS] POST /api/eval/token"

# 5. Verify exact 8 MCP tools
TOOLS_OUT=$(curl -fsS -X POST "$BASE_URL/mcp" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')

for TOOL in search_restaurants get_menu add_to_cart view_cart preview_order place_order track_order cancel_order; do
  echo "$TOOLS_OUT" | grep -q "$TOOL" || { echo "[FAIL] Missing MCP tool: $TOOL"; exit 1; }
done
echo "[PASS] All 8 required MCP tools exposed"

# 6. Closed restaurant block (R013)
CLOSED_DISH=$(curl -fsS "$BASE_URL/api/restaurants/R013/menu" \
  -H "Authorization: Bearer $TOKEN" \
  | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).dishes[0].id)")
CLOSED_STATUS=$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$BASE_URL/api/cart/items" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"dishId\":\"$CLOSED_DISH\",\"quantity\":1}")
[[ "$CLOSED_STATUS" == "409" ]] || { echo "[FAIL] Expected 409 on closed R013, got $CLOSED_STATUS"; exit 1; }
echo "[PASS] Closed restaurant R013 blocked (409)"

echo "=== Live verification PASSED ==="
