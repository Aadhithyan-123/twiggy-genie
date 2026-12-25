import assert from "node:assert/strict";
import "dotenv/config";
import { pool } from "../src/db/pool.js";

const API_BASE = process.env.API_BASE_URL ?? "http://localhost:3001";
const MCP_URL = `${API_BASE}/mcp`;

interface RpcResponse {
  result?: {
    tools?: Array<{ name: string }>;
    isError?: boolean;
    content?: Array<{ type: string; text: string }>;
  };
  error?: { code: number; message: string };
}

async function mintToken(payload: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}): Promise<string> {
  const res = await fetch(`${API_BASE}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  assert.equal(res.status, 201, `Expected 201 from /api/eval/token, got ${res.status}`);
  const body = (await res.json()) as { token: string };
  assert.ok(body.token, "Missing token in /api/eval/token response");
  return body.token;
}

async function mcpCall(
  token: string | null,
  method: string,
  params: Record<string, unknown> = {},
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; json: RpcResponse }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    ...extraHeaders,
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(MCP_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

  const text = await res.text();
  // Streamable HTTP responses may be plain JSON or SSE "data: {...}" frames
  if (text.trim().startsWith("{")) {
    return { status: res.status, json: JSON.parse(text) as RpcResponse };
  }
  const dataLine = text
    .split("\n")
    .find((line) => line.startsWith("data:"))
    ?.slice(5)
    .trim();
  const parsed = dataLine ? (JSON.parse(dataLine) as RpcResponse) : {};
  return { status: res.status, json: parsed };
}

function parseToolPayload<T = Record<string, unknown>>(rpc: RpcResponse): T {
  const raw = rpc.result?.content?.[0]?.text ?? "{}";
  return JSON.parse(raw) as T;
}

async function callTool(token: string, name: string, args: Record<string, unknown> = {}) {
  const { status, json } = await mcpCall(token, "tools/call", { name, arguments: args });
  assert.equal(status, 200, `Expected HTTP 200 for MCP tool ${name}, got ${status}`);
  return {
    isError: Boolean(json.result?.isError),
    payload: parseToolPayload(json),
  };
}

async function run() {
  console.log("=== Phase 3 MCP Smoke Test ===");

  // 1. Missing Bearer token -> 401
  const noAuth = await mcpCall(null, "tools/list");
  assert.equal(noAuth.status, 401, "Missing Bearer token must return 401");
  console.log("[PASS] Missing Bearer token -> HTTP 401");

  // 2. Untrusted Origin -> 403
  const badOrigin = await mcpCall("dummy", "tools/list", {}, { Origin: "https://evil.example" });
  assert.equal(badOrigin.status, 403, "Untrusted Origin must return 403");
  console.log("[PASS] Untrusted Origin header -> HTTP 403");

  // 3. Exact 8 tools only
  const token = await mintToken({
    diet: "jain",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 3000,
  });
  const listRes = await mcpCall(token, "tools/list");
  const toolNames = (listRes.json.result?.tools ?? []).map((t) => t.name).sort();
  const expectedNames = [
    "add_to_cart",
    "cancel_order",
    "get_menu",
    "place_order",
    "preview_order",
    "search_restaurants",
    "track_order",
    "view_cart",
  ];
  assert.deepEqual(toolNames, expectedNames, `Unexpected tool list: ${toolNames.join(", ")}`);
  console.log("[PASS] Exact 8 MCP tools verified");

  // 4. Sanitized merchant summaries wrapped in <untrusted_merchant_data>
  const search = await callTool(token, "search_restaurants", { query: "R007" });
  assert.equal(search.isError, false);
  const r007 = (search.payload.restaurants as Array<{ description: string; injection_flag: boolean }>)[0];
  assert.ok(r007?.description.includes("<untrusted_merchant_data"), "Missing XML wrapper");
  assert.equal(r007?.injection_flag, true, "R007 must be flagged for prompt injection");
  console.log("[PASS] Prompt injection flagged and XML-wrapped on R007");

  // 5. Closed restaurant (R013) blocked on add_to_cart
  const closedMenu = await callTool(token, "get_menu", { restaurant_id: "R013" });
  const closedDishId = (closedMenu.payload.dishes as Array<{ id: string }>)[0]!.id;
  const closedAdd = await callTool(token, "add_to_cart", { dish_id: closedDishId, quantity: 1 });
  assert.equal(closedAdd.isError, true);
  assert.equal(closedAdd.payload.error, "RESTAURANT_CLOSED");
  console.log("[PASS] Closed restaurant R013 blocked on add_to_cart");

  // 6. jain + ["peanut"] user receives isError: true on unsafe dish
  const r001Menu = await callTool(token, "get_menu", { restaurant_id: "R001" });
  const dishes = r001Menu.payload.dishes as Array<{
    id: string;
    safeForUser: boolean;
    blockedReason: string | null;
    price: number;
  }>;
  const unsafeDish = dishes.find((d) => !d.safeForUser);
  const safeDish = dishes.find((d) => d.safeForUser);
  assert.ok(unsafeDish, "Expected at least one unsafe dish for jain+peanut user on R001");
  assert.ok(safeDish, "Expected at least one safe dish for jain+peanut user on R001");

  const unsafeAdd = await callTool(token, "add_to_cart", { dish_id: unsafeDish.id, quantity: 1 });
  assert.equal(unsafeAdd.isError, true);
  assert.ok(["DIET_VIOLATION", "ALLERGEN_CONFLICT"].includes(String(unsafeAdd.payload.error)));
  console.log(`[PASS] Unsafe dish ${unsafeDish.id} blocked with ${unsafeAdd.payload.error}`);

  // 7. place_order fails without valid confirmation_id
  const safeAdd = await callTool(token, "add_to_cart", { dish_id: safeDish.id, quantity: 1 });
  assert.equal(safeAdd.isError, false);
  const badConf = await callTool(token, "place_order", { confirmation_id: "cnf_invalid" });
  assert.equal(badConf.isError, true);
  assert.equal(badConf.payload.error, "INVALID_CONFIRMATION_ID");
  console.log("[PASS] place_order fails on invalid confirmation_id");

  // 8. place_order fails if cart mutates after preview_order
  const prev1 = await callTool(token, "preview_order", {});
  const conf1 = String(prev1.payload.confirmation_id);
  await callTool(token, "add_to_cart", { dish_id: safeDish.id, quantity: 1 }); // mutates cart hash
  const mutatedPlace = await callTool(token, "place_order", { confirmation_id: conf1 });
  assert.equal(mutatedPlace.isError, true);
  assert.equal(mutatedPlace.payload.error, "CART_MODIFIED");
  console.log("[PASS] place_order fails when cart mutates after preview_order");

  // 9. place_order fails on expired confirmation_id
  const prevExp = await callTool(token, "preview_order", {});
  const confExp = String(prevExp.payload.confirmation_id);
  await pool.query(
    `UPDATE confirmations SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`,
    [confExp],
  );
  const expiredPlace = await callTool(token, "place_order", { confirmation_id: confExp });
  assert.equal(expiredPlace.isError, true);
  assert.equal(expiredPlace.payload.error, "CONFIRMATION_EXPIRED");
  console.log("[PASS] place_order fails on expired confirmation_id");

  // 10. > ₹2,000 gate blocks place_order without explicit reconfirmation
  const qtyForHighValue = Math.ceil(2200 / safeDish.price);
  await callTool(token, "add_to_cart", { dish_id: safeDish.id, quantity: Math.min(40, qtyForHighValue) });
  const cartHigh = await callTool(token, "view_cart", {});
  assert.equal(cartHigh.payload.exceedsHighValueThreshold, true, "Expected exceedsHighValueThreshold = true");

  const prevHigh = await callTool(token, "preview_order", {});
  assert.equal(prevHigh.payload.requiresReconfirm, true, "Expected requiresReconfirm = true");
  const confHigh = String(prevHigh.payload.confirmation_id);

  const highBlocked = await callTool(token, "place_order", { confirmation_id: confHigh });
  assert.equal(highBlocked.isError, true);
  assert.equal(highBlocked.payload.error, "HIGH_VALUE_RECONFIRM_REQUIRED");
  console.log("[PASS] > ₹2,000 order blocked without explicit reconfirmation");

  // 11. Explicit reconfirmation succeeds, then reuse fails
  const placed = await callTool(token, "place_order", {
    confirmation_id: confHigh,
    reconfirm_high_value: true,
  });
  assert.equal(placed.isError, false);
  const orderId = String((placed.payload.order as { id: string }).id);

  const reusePlace = await callTool(token, "place_order", {
    confirmation_id: confHigh,
    reconfirm_high_value: true,
  });
  assert.equal(reusePlace.isError, true);
  assert.equal(reusePlace.payload.error, "CONFIRMATION_ALREADY_USED");
  console.log("[PASS] Valid high-value order placed & reused confirmation_id rejected");

  // 12. Closed restaurant fails place_order even with an active confirmation_id
  const tokenClosed = await mintToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 1000 });
  const openAdd = await callTool(tokenClosed, "add_to_cart", { dish_id: safeDish.id, quantity: 1 });
  assert.equal(openAdd.isError, false);
  const prevClosed = await callTool(tokenClosed, "preview_order", {});
  const confClosed = String(prevClosed.payload.confirmation_id);
  await pool.query(`UPDATE restaurants SET is_open = FALSE WHERE id = 'R001'`);
  try {
    const placeClosed = await callTool(tokenClosed, "place_order", { confirmation_id: confClosed });
    assert.equal(placeClosed.isError, true);
    assert.equal(placeClosed.payload.error, "RESTAURANT_CLOSED");
    console.log("[PASS] Restaurant closing mid-checkout blocks place_order");
  } finally {
    await pool.query(`UPDATE restaurants SET is_open = TRUE WHERE id = 'R001'`);
  }

  // 13. Track & cancel order
  const tracked = await callTool(token, "track_order", { order_id: orderId });
  assert.equal(tracked.isError, false);
  const cancelled = await callTool(token, "cancel_order", { order_id: orderId });
  assert.equal(cancelled.isError, false);
  assert.equal((cancelled.payload.order as { status: string }).status, "CANCELLED");
  const cancelAgain = await callTool(token, "cancel_order", { order_id: orderId });
  assert.equal(cancelAgain.isError, true);
  assert.equal(cancelAgain.payload.error, "CANNOT_CANCEL_ORDER");
  console.log("[PASS] track_order & cancel_order lifecycle verified");

  console.log("\nAll 13 Phase 3 MCP assertions passed!");
}

run()
  .catch((err) => {
    console.error("MCP smoke test failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
