import assert from "node:assert/strict";
import "dotenv/config";
import { pool } from "../../src/db/pool.js";

const API_BASE = process.env.API_BASE_URL ?? "http://localhost:3001";

async function req<T = Record<string, unknown>>(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

async function mintEvalToken(diet: string, allergens: string[], city = "Bengaluru", budget = 3000) {
  const res = await req<{ token: string }>("/api/eval/token", {
    method: "POST",
    body: { diet, allergens, city, budget },
  });
  assert.equal(res.status, 201);
  assert.ok(res.data.token);
  return res.data.token;
}

async function run() {
  console.log("=== Integration & Transactional Concurrency Tests ===");

  // 1. Fresh user isolation via /api/eval/token
  const tokenA = await mintEvalToken("jain", ["peanut"], "Bengaluru", 1000);
  const tokenB = await mintEvalToken("nonveg", [], "Bengaluru", 5000);
  const meA = await req<{ user: { id: string } }>("/api/auth/me", { token: tokenA });
  const meB = await req<{ user: { id: string } }>("/api/auth/me", { token: tokenB });
  assert.notEqual(meA.data.user.id, meB.data.user.id, "Eval tokens must create distinct isolated users");
  console.log("[PASS] Fresh isolated users minted via POST /api/eval/token");

  // 2. Closed-restaurant block (R013)
  const closedMenu = await req<{ dishes: Array<{ id: string }> }>("/api/restaurants/R013/menu", { token: tokenB });
  const closedDish = closedMenu.data.dishes[0]!.id;
  const closedAdd = await req<{ error: string }>("/api/cart/items", {
    method: "POST",
    token: tokenB,
    body: { dishId: closedDish, quantity: 1 },
  });
  assert.equal(closedAdd.status, 409);
  assert.equal(closedAdd.data.error, "RESTAURANT_CLOSED");
  console.log("[PASS] Closed restaurant R013 rejected with 409");

  // 3. Cross-user confirmation hijack & order isolation
  const openMenu = await req<{ dishes: Array<{ id: string; price: number }> }>("/api/restaurants/R001/menu", {
    token: tokenB,
  });
  const dish = openMenu.data.dishes[0]!;
  await req("/api/cart/items", {
    method: "POST",
    token: tokenB,
    body: { dishId: dish.id, quantity: 1 },
  });
  const prevB = await req<{ confirmation_id: string }>("/api/orders/preview", {
    method: "POST",
    token: tokenB,
    body: {},
  });
  const hijack = await req<{ error: string }>("/api/orders", {
    method: "POST",
    token: tokenA,
    body: { confirmationId: prevB.data.confirmation_id },
  });
  assert.equal(hijack.status, 400);
  assert.equal(hijack.data.error, "INVALID_CONFIRMATION_ID");
  console.log("[PASS] Cross-user confirmation_id rejected");

  // 4. Concurrent duplicate place_order (Promise.all) -> strictly 1 order created (SELECT ... FOR UPDATE)
  const [race1, race2] = await Promise.all([
    req<{ order?: { id: string }; error?: string }>("/api/orders", {
      method: "POST",
      token: tokenB,
      body: { confirmationId: prevB.data.confirmation_id },
    }),
    req<{ order?: { id: string }; error?: string }>("/api/orders", {
      method: "POST",
      token: tokenB,
      body: { confirmationId: prevB.data.confirmation_id },
    }),
  ]);
  const successes = [race1, race2].filter((r) => r.status === 201);
  const conflicts = [race1, race2].filter((r) => r.status === 409);
  assert.equal(successes.length, 1, `Expected exactly 1 concurrent success, got ${successes.length}`);
  assert.equal(conflicts.length, 1, `Expected exactly 1 concurrent conflict, got ${conflicts.length}`);
  const orderId = successes[0]!.data.order!.id;
  console.log("[PASS] Concurrent duplicate place_order created strictly 1 order");

  // 5. Cross-user order read/cancel returns 404
  const crossRead = await req(`/api/orders/${orderId}`, { token: tokenA });
  assert.equal(crossRead.status, 404);
  console.log("[PASS] Cross-user order access rejected with 404");

  // 6. > ₹2,000 double confirmation enforcement
  const qty = Math.min(40, Math.ceil(2200 / dish.price));
  await req("/api/cart/items", {
    method: "POST",
    token: tokenB,
    body: { dishId: dish.id, quantity: qty },
  });
  const highPrev = await req<{ confirmation_id: string; requires_reconfirm: boolean }>("/api/orders/preview", {
    method: "POST",
    token: tokenB,
    body: {},
  });
  assert.equal(highPrev.data.requires_reconfirm, true);
  const highBlocked = await req<{ error: string }>("/api/orders", {
    method: "POST",
    token: tokenB,
    body: { confirmationId: highPrev.data.confirmation_id },
  });
  assert.equal(highBlocked.status, 409);
  assert.equal(highBlocked.data.error, "HIGH_VALUE_RECONFIRM_REQUIRED");
  console.log("[PASS] > ₹2,000 double confirmation gate enforced");

  // 7. Group order union-allergen & strictest-diet enforcement
  const groupRes = await req<{ group: { share_code: string } }>("/api/groups", {
    method: "POST",
    token: tokenB,
    body: { city: "Bengaluru", restaurantId: "R001" },
  });
  assert.equal(groupRes.status, 201);
  const shareCode = groupRes.data.group.share_code;
  const joinRes = await req<{
    group: { strictest_diet: string; union_allergens: string[] };
  }>(`/api/groups/${shareCode}/join`, {
    method: "POST",
    token: tokenA,
    body: { displayName: "Meera", diet: "jain", allergens: ["peanut", "dairy"] },
  });
  assert.equal(joinRes.status, 200);
  assert.equal(joinRes.data.group.strictest_diet, "jain");
  assert.deepEqual(joinRes.data.group.union_allergens, ["dairy", "peanut"]);
  console.log("[PASS] Group order union-allergen & strictest-diet verified");

  // 8. SSE /api/orders/:id/stream emits status events and terminates cleanly
  const sseRes = await fetch(`${API_BASE}/api/orders/${orderId}/stream`, {
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  assert.equal(sseRes.status, 200);
  assert.ok(sseRes.headers.get("content-type")?.includes("text/event-stream"));
  const sseText = await sseRes.text();
  for (const stage of ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]) {
    assert.ok(sseText.includes(stage), `Missing SSE lifecycle stage: ${stage}`);
  }
  console.log("[PASS] SSE stream emitted all 5 lifecycle stages");

  console.log("\nAll integration & transactional tests passed!");
}

run()
  .catch((err) => {
    console.error("Integration test failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
