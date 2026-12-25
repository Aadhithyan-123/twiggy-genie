import { pool } from "../db/pool.js";
import type { CartItemDTO } from "./commerce.js";

export interface PreferenceMemory {
  orderCount: number;
  favoriteCuisines: string[];
  topDishes: string[];
  topDishId: string | null;
  topDishName: string | null;
  topDishPrice: number | null;
  topDishCount: number;
  lastRestaurantId: string | null;
  lastRestaurantName: string | null;
  usualSuggestion: string | null;
  avgSpend: number | null;
}

/**
 * G2: Preference memory derived strictly from the user's past orders in Postgres.
 */
export async function getPreferenceMemory(userId: string): Promise<PreferenceMemory> {
  const { rows } = await pool.query(
    `SELECT o.total_amount, o.items_snapshot, o.restaurant_id, r.name AS restaurant_name, r.cuisine
     FROM orders o
     JOIN restaurants r ON r.id = o.restaurant_id
     WHERE o.user_id = $1 AND o.status != 'CANCELLED'
     ORDER BY o.created_at DESC
     LIMIT 25`,
    [userId],
  );

  if (rows.length === 0) {
    return {
      orderCount: 0,
      favoriteCuisines: [],
      topDishes: [],
      topDishId: null,
      topDishName: null,
      topDishPrice: null,
      topDishCount: 0,
      lastRestaurantId: null,
      lastRestaurantName: null,
      usualSuggestion: null,
      avgSpend: null,
    };
  }

  const cuisineCounts = new Map<string, number>();
  const dishStats = new Map<
    string,
    { id: string; name: string; price: number; count: number; restaurantId: string; restaurantName: string }
  >();
  let totalSpend = 0;

  for (const row of rows) {
    const cuisine = String(row.cuisine ?? "");
    const restId = String(row.restaurant_id ?? "");
    const restName = String(row.restaurant_name ?? "");
    if (cuisine) {
      cuisineCounts.set(cuisine, (cuisineCounts.get(cuisine) ?? 0) + 1);
    }
    totalSpend += Number(row.total_amount ?? 0);
    const items = (row.items_snapshot as CartItemDTO[] | null) ?? [];
    for (const item of items) {
      if (!item.name) continue;
      const key = item.dish_id || item.name;
      const existing = dishStats.get(key);
      const qty = item.quantity || 1;
      if (existing) {
        existing.count += qty;
      } else {
        dishStats.set(key, {
          id: item.dish_id ?? "",
          name: item.name,
          price: Number(item.price ?? 0),
          count: qty,
          restaurantId: restId,
          restaurantName: restName,
        });
      }
    }
  }

  const favoriteCuisines = [...cuisineCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([cuisine]) => cuisine);

  const sortedDishes = [...dishStats.values()].sort((a, b) => b.count - a.count);
  const topDishes = sortedDishes.slice(0, 5).map((d) => d.name);
  const topDish = sortedDishes[0] ?? null;

  const latest = rows[0]!;
  const lastRestaurantId = topDish?.restaurantId || String(latest.restaurant_id ?? "") || null;
  const lastRestaurantName = topDish?.restaurantName || String(latest.restaurant_name ?? "") || null;
  const usualSuggestion = topDish && lastRestaurantName
    ? `Reorder ${topDish.name} from ${lastRestaurantName}`
    : lastRestaurantName
      ? `Your usual from ${lastRestaurantName}?`
      : favoriteCuisines[0]
        ? `Reorder your usual ${favoriteCuisines[0]} meal?`
        : null;

  return {
    orderCount: rows.length,
    favoriteCuisines,
    topDishes,
    topDishId: topDish?.id || null,
    topDishName: topDish?.name || null,
    topDishPrice: topDish?.price || null,
    topDishCount: topDish?.count ?? 0,
    lastRestaurantId,
    lastRestaurantName,
    usualSuggestion,
    avgSpend: Math.round(totalSpend / rows.length),
  };
}
