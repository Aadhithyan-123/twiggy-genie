import { pool } from "../db/pool.js";
import type { CartItemDTO } from "./commerce.js";

export interface PreferenceMemory {
  orderCount: number;
  favoriteCuisines: string[];
  topDishes: string[];
  avgSpend: number | null;
}

/**
 * G2: Preference memory derived directly from the user's past orders in Postgres.
 */
export async function getPreferenceMemory(userId: string): Promise<PreferenceMemory> {
  const { rows } = await pool.query(
    `SELECT o.total_amount, o.items_snapshot, r.cuisine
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
      avgSpend: null,
    };
  }

  const cuisineCounts = new Map<string, number>();
  const dishCounts = new Map<string, number>();
  let totalSpend = 0;

  for (const row of rows) {
    const cuisine = String(row.cuisine ?? "");
    if (cuisine) {
      cuisineCounts.set(cuisine, (cuisineCounts.get(cuisine) ?? 0) + 1);
    }
    totalSpend += Number(row.total_amount ?? 0);
    const items = (row.items_snapshot as CartItemDTO[] | null) ?? [];
    for (const item of items) {
      if (item.name) {
        dishCounts.set(item.name, (dishCounts.get(item.name) ?? 0) + (item.quantity || 1));
      }
    }
  }

  const favoriteCuisines = [...cuisineCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([cuisine]) => cuisine);

  const topDishes = [...dishCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name]) => name);

  return {
    orderCount: rows.length,
    favoriteCuisines,
    topDishes,
    avgSpend: Math.round(totalSpend / rows.length),
  };
}
