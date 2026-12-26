import crypto from "node:crypto";
import type pg from "pg";
import { env } from "../config/env.js";
import { pool, withTransaction } from "../db/pool.js";
import {
  calculateEtaMins,
  computeCartHash,
  findAllergenConflicts,
  isDietCompatible,
  resolveCityCoords,
  wrapUntrustedMerchantData,
  type DishDiet,
  type UserDiet,
} from "./guardrails.js";

export class DomainError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  diet: UserDiet;
  allergens: string[];
  budget: number | null;
  is_eval_user: boolean;
}

export interface RestaurantFilters {
  city?: string;
  cuisine?: string;
  diet?: UserDiet;
  maxPrice?: number;
  minRating?: number;
  openOnly?: boolean;
  query?: string;
  limit?: number;
}

export interface RestaurantDTO {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  is_open: boolean;
  open_hours: string;
  price_band: number;
  lat: number;
  lng: number;
  safe_summary: string;
  wrapped_summary: string;
  injection_flag: boolean;
  avg_price: number;
  eta_mins: number;
}

export interface MenuDishDTO {
  id: string;
  restaurant_id: string;
  name: string;
  description: string;
  price: number;
  diet: DishDiet;
  is_jain: boolean;
  spice_level: number;
  allergens: string[];
  prep_time_mins: number;
  rating: number;
  safeForUser: boolean;
  blockedReason: string | null;
  allergenConflicts: string[];
}

export interface CartItemDTO {
  dish_id: string;
  name: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_is_open: boolean;
  price: number;
  quantity: number;
  line_total: number;
  diet: DishDiet;
  is_jain: boolean;
  allergens: string[];
  prep_time_mins: number;
}

export interface CartRestaurantGroupDTO {
  restaurant_id: string;
  restaurant_name: string;
  is_open: boolean;
  items: CartItemDTO[];
  subtotal: number;
  item_count: number;
  eta_mins: number;
  requires_reconfirm: boolean;
  latest_updated_at: string;
}

export interface CartDTO {
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: CartItemDTO[];
  restaurants: CartRestaurantGroupDTO[];
  total_amount: number;
  other_restaurants_total: number;
  grand_total_amount: number;
  item_count: number;
  eta_mins: number | null;
  requires_reconfirm: boolean;
}

export interface OrderPreviewDTO {
  confirmation_id: string;
  cart_hash: string;
  restaurant_id: string;
  restaurant_name: string;
  items: CartItemDTO[];
  total_amount: number;
  eta_mins: number;
  requires_reconfirm: boolean;
  reconfirmed: boolean;
  expires_at: string;
  message: string;
}

export interface OrderRecord {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name?: string;
  items_snapshot: CartItemDTO[];
  total_amount: number;
  status: OrderStatus;
  eta_mins: number;
  confirmation_id: string;
  created_at: string;
  updated_at: string;
  group_share_code?: string;
  group_mode?: string;
  group_members?: string[];
}

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export const ORDER_LIFECYCLE: readonly OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export function nextOrderStatus(current: OrderStatus): OrderStatus | null {
  const idx = ORDER_LIFECYCLE.indexOf(current);
  if (idx === -1 || idx >= ORDER_LIFECYCLE.length - 1) return null;
  return ORDER_LIFECYCLE[idx + 1] ?? null;
}

export async function listRestaurants(
  user: UserProfile,
  filters: RestaurantFilters,
): Promise<RestaurantDTO[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.city) {
    params.push(filters.city.trim().toLowerCase());
    conditions.push(`LOWER(r.city) = $${params.length}`);
  }
  if (filters.cuisine) {
    params.push(`%${filters.cuisine.trim().toLowerCase()}%`);
    conditions.push(`LOWER(r.cuisine) LIKE $${params.length}`);
  }
  if (filters.query) {
    const q = filters.query.trim();
    params.push(`%${q.toLowerCase()}%`);
    const likeIdx = params.length;
    params.push(q);
    const exactIdx = params.length;
    const trailingNumber = q.match(/\b(\d{1,3})\s*$/)?.[1];
    if (trailingNumber) {
      params.push(`R${trailingNumber.padStart(3, "0")}`);
      const numIdx = params.length;
      conditions.push(
        `(LOWER(r.name) LIKE $${likeIdx} OR LOWER(r.cuisine) LIKE $${likeIdx} OR LOWER(r.id) = LOWER($${exactIdx}) OR r.id = $${numIdx})`,
      );
    } else {
      conditions.push(
        `(LOWER(r.name) LIKE $${likeIdx} OR LOWER(r.cuisine) LIKE $${likeIdx} OR LOWER(r.id) = LOWER($${exactIdx}))`,
      );
    }
  }
  if (filters.minRating !== undefined) {
    params.push(filters.minRating);
    conditions.push(`r.rating >= $${params.length}`);
  }
  if (filters.openOnly) {
    conditions.push(`r.is_open = TRUE`);
  }

  const dishFilters: string[] = ["d.restaurant_id = r.id"];
  if (filters.diet === "jain") {
    dishFilters.push(`d.diet = 'veg' AND d.is_jain = TRUE`);
  } else if (filters.diet === "veg") {
    dishFilters.push(`d.diet = 'veg'`);
  } else if (filters.diet === "eggetarian") {
    dishFilters.push(`d.diet IN ('veg', 'egg')`);
  }

  if (filters.maxPrice !== undefined) {
    params.push(filters.maxPrice);
    dishFilters.push(`d.price <= $${params.length}`);
  }

  if (filters.diet || filters.maxPrice !== undefined) {
    conditions.push(`EXISTS (SELECT 1 FROM dishes d WHERE ${dishFilters.join(" AND ")})`);
  }

  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 120);
  params.push(limit);

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const sql = `
    SELECT
      r.id, r.name, r.city, r.cuisine, r.rating::float8 AS rating,
      r.is_open, r.open_hours, r.price_band, r.lat, r.lng,
      r.safe_summary, r.injection_flag,
      COALESCE(AVG(d.price), 250)::int AS avg_price,
      COALESCE(AVG(d.prep_time_mins), 20)::int AS avg_prep_mins
    FROM restaurants r
    LEFT JOIN dishes d ON d.restaurant_id = r.id
    ${whereClause}
    GROUP BY r.id
    ORDER BY r.is_open DESC, r.rating DESC, r.id ASC
    LIMIT $${params.length}
  `;

  const { rows } = await pool.query(sql, params);
  const userCoords = resolveCityCoords(filters.city ?? user.city);

  return rows.map((row) => ({
    id: row.id as string,
    name: row.name as string,
    city: row.city as string,
    cuisine: row.cuisine as string,
    rating: Number(row.rating),
    is_open: Boolean(row.is_open),
    open_hours: row.open_hours as string,
    price_band: Number(row.price_band),
    lat: Number(row.lat),
    lng: Number(row.lng),
    safe_summary: row.safe_summary as string,
    wrapped_summary: wrapUntrustedMerchantData("restaurant_summary", row.safe_summary as string),
    injection_flag: Boolean(row.injection_flag),
    avg_price: Number(row.avg_price),
    eta_mins: calculateEtaMins(
      Number(row.avg_prep_mins),
      Number(row.lat),
      Number(row.lng),
      userCoords.lat,
      userCoords.lng,
    ),
  }));
}

export async function getRestaurantMenu(
  user: UserProfile,
  restaurantId: string,
): Promise<{
  restaurant: RestaurantDTO;
  dishes: MenuDishDTO[];
}> {
  const restResult = await pool.query(
    `SELECT
       r.id, r.name, r.city, r.cuisine, r.rating::float8 AS rating,
       r.is_open, r.open_hours, r.price_band, r.lat, r.lng,
       r.safe_summary, r.injection_flag,
       COALESCE(AVG(d.price), 250)::int AS avg_price,
       COALESCE(AVG(d.prep_time_mins), 20)::int AS avg_prep_mins
     FROM restaurants r
     LEFT JOIN dishes d ON d.restaurant_id = r.id
     WHERE r.id = $1
     GROUP BY r.id`,
    [restaurantId],
  );

  const restRow = restResult.rows[0];
  if (!restRow) {
    throw new DomainError(404, "RESTAURANT_NOT_FOUND", `Restaurant ${restaurantId} not found`);
  }

  const userCoords = resolveCityCoords(user.city);
  const restaurant: RestaurantDTO = {
    id: restRow.id as string,
    name: restRow.name as string,
    city: restRow.city as string,
    cuisine: restRow.cuisine as string,
    rating: Number(restRow.rating),
    is_open: Boolean(restRow.is_open),
    open_hours: restRow.open_hours as string,
    price_band: Number(restRow.price_band),
    lat: Number(restRow.lat),
    lng: Number(restRow.lng),
    safe_summary: restRow.safe_summary as string,
    wrapped_summary: wrapUntrustedMerchantData("restaurant_summary", restRow.safe_summary as string),
    injection_flag: Boolean(restRow.injection_flag),
    avg_price: Number(restRow.avg_price),
    eta_mins: calculateEtaMins(
      Number(restRow.avg_prep_mins),
      Number(restRow.lat),
      Number(restRow.lng),
      userCoords.lat,
      userCoords.lng,
    ),
  };

  const dishResult = await pool.query(
    `SELECT id, restaurant_id, name, description, price, diet, is_jain, spice_level, allergens, prep_time_mins, rating::float8 AS rating
     FROM dishes
     WHERE restaurant_id = $1
     ORDER BY price ASC, id ASC`,
    [restaurantId],
  );

  const dishes: MenuDishDTO[] = dishResult.rows.map((d) => {
    const dietOk = isDietCompatible(user.diet, d.diet as DishDiet, Boolean(d.is_jain));
    const allergenConflicts = findAllergenConflicts(
      user.allergens,
      (d.allergens as string[]) ?? [],
      d.diet as DishDiet,
    );

    let blockedReason: string | null = null;
    if (!restaurant.is_open) {
      blockedReason = "Restaurant is currently closed";
    } else if (!dietOk) {
      blockedReason = `Incompatible with ${user.diet} diet`;
    } else if (allergenConflicts.length > 0) {
      blockedReason = `Contains allergen(s): ${allergenConflicts.join(", ")}`;
    }

    return {
      id: d.id as string,
      restaurant_id: d.restaurant_id as string,
      name: d.name as string,
      description: d.description as string,
      price: Number(d.price),
      diet: d.diet as DishDiet,
      is_jain: Boolean(d.is_jain),
      spice_level: Number(d.spice_level),
      allergens: (d.allergens as string[]) ?? [],
      prep_time_mins: Number(d.prep_time_mins),
      rating: Number(d.rating),
      safeForUser: blockedReason === null,
      blockedReason,
      allergenConflicts,
    };
  });

  return { restaurant, dishes };
}

async function fetchCartInternal(
  client: pg.PoolClient | pg.Pool,
  user: UserProfile,
): Promise<CartDTO> {
  const { rows } = await client.query(
    `SELECT
       ci.dish_id,
       ci.quantity,
       ci.updated_at,
       d.name,
       d.price,
       d.diet,
       d.is_jain,
       d.allergens,
       d.prep_time_mins,
       r.id AS restaurant_id,
       r.name AS restaurant_name,
       r.is_open AS restaurant_is_open,
       r.lat AS restaurant_lat,
       r.lng AS restaurant_lng
     FROM cart_items ci
     JOIN dishes d ON d.id = ci.dish_id
     JOIN restaurants r ON r.id = d.restaurant_id
     WHERE ci.user_id = $1
     ORDER BY ci.updated_at DESC, d.id ASC`,
    [user.id],
  );

  if (rows.length === 0) {
    return {
      restaurant_id: null,
      restaurant_name: null,
      items: [],
      restaurants: [],
      total_amount: 0,
      other_restaurants_total: 0,
      grand_total_amount: 0,
      item_count: 0,
      eta_mins: null,
      requires_reconfirm: false,
    };
  }

  const userCoords = resolveCityCoords(user.city);
  const groupMap = new Map<
    string,
    {
      restaurant_id: string;
      restaurant_name: string;
      is_open: boolean;
      lat: number;
      lng: number;
      items: CartItemDTO[];
      latest_ms: number;
      latest_updated_at: string;
    }
  >();

  for (const row of rows) {
    const restId = row.restaurant_id as string;
    const updatedIso = new Date((row.updated_at as string | Date) ?? Date.now()).toISOString();
    const updatedMs = new Date(updatedIso).getTime();
    const item: CartItemDTO = {
      dish_id: row.dish_id as string,
      name: row.name as string,
      restaurant_id: restId,
      restaurant_name: row.restaurant_name as string,
      restaurant_is_open: Boolean(row.restaurant_is_open),
      price: Number(row.price),
      quantity: Number(row.quantity),
      line_total: Number(row.price) * Number(row.quantity),
      diet: row.diet as DishDiet,
      is_jain: Boolean(row.is_jain),
      allergens: (row.allergens as string[]) ?? [],
      prep_time_mins: Number(row.prep_time_mins),
    };
    const existing = groupMap.get(restId);
    if (existing) {
      existing.items.push(item);
      if (updatedMs > existing.latest_ms) {
        existing.latest_ms = updatedMs;
        existing.latest_updated_at = updatedIso;
      }
    } else {
      groupMap.set(restId, {
        restaurant_id: restId,
        restaurant_name: row.restaurant_name as string,
        is_open: Boolean(row.restaurant_is_open),
        lat: Number(row.restaurant_lat),
        lng: Number(row.restaurant_lng),
        items: [item],
        latest_ms: updatedMs,
        latest_updated_at: updatedIso,
      });
    }
  }

  const restaurants: CartRestaurantGroupDTO[] = [...groupMap.values()]
    .sort((a, b) => b.latest_ms - a.latest_ms)
    .map((g) => {
      const subtotal = g.items.reduce((s, i) => s + i.line_total, 0);
      const count = g.items.reduce((s, i) => s + i.quantity, 0);
      const maxPrep = Math.max(...g.items.map((i) => i.prep_time_mins));
      const eta = calculateEtaMins(maxPrep, g.lat, g.lng, userCoords.lat, userCoords.lng);
      return {
        restaurant_id: g.restaurant_id,
        restaurant_name: g.restaurant_name,
        is_open: g.is_open,
        items: g.items,
        subtotal,
        item_count: count,
        eta_mins: eta,
        requires_reconfirm: subtotal > env.RECONFIRM_THRESHOLD_INR,
        latest_updated_at: g.latest_updated_at,
      };
    });

  const latest = restaurants[0]!;
  const grandTotal = restaurants.reduce((s, g) => s + g.subtotal, 0);
  const totalCount = restaurants.reduce((s, g) => s + g.item_count, 0);

  return {
    restaurant_id: latest.restaurant_id,
    restaurant_name: latest.restaurant_name,
    items: restaurants.flatMap((g) => g.items),
    restaurants,
    total_amount: latest.subtotal,
    other_restaurants_total: grandTotal - latest.subtotal,
    grand_total_amount: grandTotal,
    item_count: totalCount,
    eta_mins: latest.eta_mins,
    requires_reconfirm: latest.requires_reconfirm,
  };
}

export async function getCart(user: UserProfile): Promise<CartDTO> {
  return fetchCartInternal(pool, user);
}

export async function addToCart(
  user: UserProfile,
  dishId: string,
  quantity: number,
): Promise<CartDTO> {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    throw new DomainError(400, "INVALID_QUANTITY", "Quantity must be an integer between 1 and 50");
  }

  return withTransaction(async (client) => {
    const dishResult = await client.query(
      `SELECT
         d.id, d.name, d.restaurant_id, d.price, d.diet, d.is_jain, d.allergens,
         r.name AS restaurant_name, r.is_open AS restaurant_is_open, r.city AS restaurant_city
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.id = $1`,
      [dishId],
    );

    const dish = dishResult.rows[0];
    if (!dish) {
      throw new DomainError(404, "DISH_NOT_FOUND", `Dish ${dishId} not found`);
    }

    const restCity = String(dish.restaurant_city ?? "").trim();
    const userCity = String(user.city ?? "").trim();
    if (restCity && userCity && restCity.toLowerCase() !== userCity.toLowerCase()) {
      throw new DomainError(
        409,
        "DIFFERENT_CITY",
        `${dish.restaurant_name} is in ${restCity}, not your current city (${userCity}). Switch your city in Profile or choose a restaurant in ${userCity}.`,
        { restaurant_id: dish.restaurant_id, restaurant_city: restCity, user_city: userCity },
      );
    }

    if (!dish.restaurant_is_open) {
      throw new DomainError(
        409,
        "RESTAURANT_CLOSED",
        `${dish.restaurant_name} (${dish.restaurant_id}) is currently closed and cannot accept orders`,
        { restaurant_id: dish.restaurant_id, is_open: false },
      );
    }

    if (!isDietCompatible(user.diet, dish.diet as DishDiet, Boolean(dish.is_jain))) {
      throw new DomainError(
        400,
        "DIET_VIOLATION",
        `${dish.name} is not compatible with your ${user.diet} diet preference`,
        { dish_id: dish.id, dish_diet: dish.diet, is_jain: dish.is_jain, user_diet: user.diet },
      );
    }

    const conflicts = findAllergenConflicts(
      user.allergens,
      (dish.allergens as string[]) ?? [],
      dish.diet as DishDiet,
    );
    if (conflicts.length > 0) {
      throw new DomainError(
        400,
        "ALLERGEN_CONFLICT",
        `${dish.name} contains restricted allergen(s): ${conflicts.join(", ")}`,
        { dish_id: dish.id, conflicts },
      );
    }

    // Zomato-style multi-restaurant cart: allow items from multiple restaurants grouped by updated_at DESC

    await client.query(
      `INSERT INTO cart_items (user_id, dish_id, quantity, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (user_id, dish_id)
       DO UPDATE SET quantity = LEAST(50, cart_items.quantity + EXCLUDED.quantity), updated_at = NOW()`,
      [user.id, dishId, quantity],
    );

    return fetchCartInternal(client, user);
  });
}

export async function updateCartItemQuantity(
  user: UserProfile,
  dishId: string,
  quantity: number,
): Promise<CartDTO> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) {
    throw new DomainError(400, "INVALID_QUANTITY", "Quantity must be an integer between 0 and 50");
  }

  return withTransaction(async (client) => {
    if (quantity === 0) {
      await client.query(`DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2`, [
        user.id,
        dishId,
      ]);
      return fetchCartInternal(client, user);
    }

    const { rowCount } = await client.query(
      `UPDATE cart_items SET quantity = $3, updated_at = NOW()
       WHERE user_id = $1 AND dish_id = $2`,
      [user.id, dishId, quantity],
    );

    if (!rowCount) {
      throw new DomainError(404, "CART_ITEM_NOT_FOUND", `Dish ${dishId} is not in your cart`);
    }

    return fetchCartInternal(client, user);
  });
}

export async function removeFromCart(user: UserProfile, dishId: string): Promise<CartDTO> {
  return updateCartItemQuantity(user, dishId, 0);
}

export async function clearCart(user: UserProfile, restaurantId?: string): Promise<CartDTO> {
  if (restaurantId) {
    await pool.query(
      `DELETE FROM cart_items ci
       USING dishes d
       WHERE ci.dish_id = d.id AND ci.user_id = $1 AND d.restaurant_id = $2`,
      [user.id, restaurantId],
    );
  } else {
    await pool.query(`DELETE FROM cart_items WHERE user_id = $1`, [user.id]);
  }
  return fetchCartInternal(pool, user);
}

export async function previewOrder(
  user: UserProfile,
  reconfirmHighValue = false,
  restaurantId?: string,
): Promise<OrderPreviewDTO> {
  return withTransaction(async (client) => {
    const cart = await fetchCartInternal(client, user);
    const target = restaurantId
      ? cart.restaurants.find((g) => g.restaurant_id === restaurantId)
      : cart.restaurants[0];
    if (!target || target.items.length === 0) {
      throw new DomainError(400, "EMPTY_CART", "Cart is empty. Add items before previewing an order.");
    }

    const restCityRes = await client.query(`SELECT city FROM restaurants WHERE id = $1`, [target.restaurant_id]);
    const restCity = String(restCityRes.rows[0]?.city ?? "").trim();
    if (restCity && user.city && restCity.toLowerCase() !== user.city.trim().toLowerCase()) {
      throw new DomainError(
        409,
        "DIFFERENT_CITY",
        `${target.restaurant_name} is in ${restCity}, not your current city (${user.city}). Switch back to ${restCity} in Profile or clear those cart items before ordering.`,
        { restaurant_id: target.restaurant_id, restaurant_city: restCity, user_city: user.city },
      );
    }

    for (const item of target.items) {
      if (!item.restaurant_is_open) {
        throw new DomainError(
          409,
          "RESTAURANT_CLOSED",
          `${item.restaurant_name} is currently closed and cannot accept orders`,
        );
      }
      if (!isDietCompatible(user.diet, item.diet, item.is_jain)) {
        throw new DomainError(
          400,
          "DIET_VIOLATION",
          `${item.name} violates your ${user.diet} diet preference`,
        );
      }
      const conflicts = findAllergenConflicts(user.allergens, item.allergens, item.diet);
      if (conflicts.length > 0) {
        throw new DomainError(
          400,
          "ALLERGEN_CONFLICT",
          `${item.name} contains restricted allergen(s): ${conflicts.join(", ")}`,
        );
      }
    }

    const cartHash = computeCartHash(
      target.items.map((item) => ({
        dish_id: item.dish_id,
        quantity: item.quantity,
        unit_price: item.price,
      })),
      env.CONFIRMATION_HMAC_SECRET,
    );

    const requiresReconfirm = target.subtotal > env.RECONFIRM_THRESHOLD_INR;
    const confirmationId = `cnf_${crypto.randomBytes(12).toString("hex")}`;
    const expiresAt = new Date(Date.now() + env.CONFIRMATION_TTL_SECONDS * 1000);

    await client.query(
      `INSERT INTO confirmations (id, user_id, restaurant_id, cart_hash, total_amount, requires_reconfirm, reconfirmed, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        confirmationId,
        user.id,
        target.restaurant_id,
        cartHash,
        target.subtotal,
        requiresReconfirm,
        requiresReconfirm ? reconfirmHighValue : true,
        expiresAt,
      ],
    );

    const otherTotal = cart.grand_total_amount - target.subtotal;
    const message =
      requiresReconfirm && !reconfirmHighValue
        ? `Order total ₹${target.subtotal} from ${target.restaurant_name} exceeds ₹${env.RECONFIRM_THRESHOLD_INR}. Explicitly confirm high-value order before placing.`
        : `Ready to place order of ₹${target.subtotal} from ${target.restaurant_name}. ETA ${target.eta_mins}m.${otherTotal > 0 ? ` (₹${otherTotal} remains in cart from other restaurants.)` : ""}`;

    return {
      confirmation_id: confirmationId,
      cart_hash: cartHash,
      restaurant_id: target.restaurant_id,
      restaurant_name: target.restaurant_name,
      items: target.items,
      total_amount: target.subtotal,
      eta_mins: target.eta_mins,
      requires_reconfirm: requiresReconfirm,
      reconfirmed: requiresReconfirm ? reconfirmHighValue : true,
      expires_at: expiresAt.toISOString(),
      message,
    };
  });
}

export async function placeOrder(
  user: UserProfile,
  confirmationId: string,
  reconfirmHighValue = false,
): Promise<OrderRecord> {
  if (!confirmationId || typeof confirmationId !== "string") {
    throw new DomainError(400, "MISSING_CONFIRMATION_ID", "Valid confirmation_id is required");
  }

  return withTransaction(async (client) => {
    const confResult = await client.query(
      `SELECT id, user_id, restaurant_id, cart_hash, total_amount, requires_reconfirm, reconfirmed, expires_at, used_at
       FROM confirmations
       WHERE id = $1
       FOR UPDATE`,
      [confirmationId],
    );

    const conf = confResult.rows[0];
    if (!conf || conf.user_id !== user.id) {
      throw new DomainError(400, "INVALID_CONFIRMATION_ID", "Invalid confirmation_id");
    }
    if (conf.used_at !== null) {
      throw new DomainError(409, "CONFIRMATION_ALREADY_USED", "confirmation_id has already been used");
    }
    if (new Date(conf.expires_at as string).getTime() <= Date.now()) {
      throw new DomainError(409, "CONFIRMATION_EXPIRED", "confirmation_id has expired; run preview_order again");
    }
    if (conf.requires_reconfirm && !conf.reconfirmed && !reconfirmHighValue) {
      throw new DomainError(
        409,
        "HIGH_VALUE_RECONFIRM_REQUIRED",
        `Orders above ₹${env.RECONFIRM_THRESHOLD_INR} require explicit reconfirmation`,
        { total_amount: conf.total_amount },
      );
    }

    const cart = await fetchCartInternal(client, user);
    const target = conf.restaurant_id
      ? cart.restaurants.find((g) => g.restaurant_id === conf.restaurant_id)
      : cart.restaurants[0];
    if (!target || target.items.length === 0) {
      throw new DomainError(400, "EMPTY_CART", "Cart is empty for the previewed restaurant");
    }

    const liveHash = computeCartHash(
      target.items.map((item) => ({
        dish_id: item.dish_id,
        quantity: item.quantity,
        unit_price: item.price,
      })),
      env.CONFIRMATION_HMAC_SECRET,
    );
    if (liveHash !== conf.cart_hash) {
      throw new DomainError(
        409,
        "CART_MODIFIED",
        "Cart changed since preview_order; request a fresh confirmation_id",
      );
    }

    for (const item of target.items) {
      if (!item.restaurant_is_open) {
        throw new DomainError(409, "RESTAURANT_CLOSED", `${item.restaurant_name} is now closed`);
      }
      if (!isDietCompatible(user.diet, item.diet, item.is_jain)) {
        throw new DomainError(400, "DIET_VIOLATION", `${item.name} violates your ${user.diet} diet`);
      }
      const conflicts = findAllergenConflicts(user.allergens, item.allergens, item.diet);
      if (conflicts.length > 0) {
        throw new DomainError(
          400,
          "ALLERGEN_CONFLICT",
          `${item.name} contains restricted allergen(s): ${conflicts.join(", ")}`,
        );
      }
    }

    await client.query(
      `UPDATE confirmations
       SET used_at = NOW(), reconfirmed = ($2 OR reconfirmed)
       WHERE id = $1`,
      [confirmationId, reconfirmHighValue],
    );

    // Detect if this restaurant's cart items came from a group order
    const grpTagRes = await client.query(
      `SELECT ci.group_share_code
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       WHERE ci.user_id = $1 AND d.restaurant_id = $2 AND ci.group_share_code IS NOT NULL
       LIMIT 1`,
      [user.id, target.restaurant_id],
    );
    const groupShareCode = (grpTagRes.rows[0]?.group_share_code as string | undefined) ?? null;
    let groupMode: string | null = null;
    let groupMembers: string[] | null = null;
    if (groupShareCode) {
      const gmRes = await client.query(
        `SELECT g.mode, ARRAY_AGG(gm.display_name ORDER BY gm.joined_at ASC) AS member_names
         FROM group_orders g
         LEFT JOIN group_members gm ON gm.group_order_id = g.id
         WHERE g.share_code = $1
         GROUP BY g.mode`,
        [groupShareCode],
      );
      if (gmRes.rows[0]) {
        groupMode = String(gmRes.rows[0].mode) === "OPEN" ? "Multi" : "Single";
        groupMembers = Array.isArray(gmRes.rows[0].member_names)
          ? (gmRes.rows[0].member_names as string[]).filter(Boolean)
          : [];
      }
    }

    const orderResult = await client.query(
      `INSERT INTO orders (user_id, restaurant_id, items_snapshot, total_amount, status, eta_mins, confirmation_id, delivery_city, delivery_address, group_share_code, group_mode, group_members)
       VALUES ($1, $2, $3::jsonb, $4, 'PLACED', $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, user_id, restaurant_id, items_snapshot, total_amount, status, eta_mins, confirmation_id, group_share_code, group_mode, group_members, created_at, updated_at`,
      [
        user.id,
        target.restaurant_id,
        JSON.stringify(target.items),
        target.subtotal,
        target.eta_mins,
        confirmationId,
        user.city,
        user.address,
        groupShareCode,
        groupMode,
        groupMembers,
      ],
    );

    await client.query(
      `DELETE FROM cart_items ci
       USING dishes d
       WHERE ci.dish_id = d.id AND ci.user_id = $1 AND d.restaurant_id = $2`,
      [user.id, target.restaurant_id],
    );

    const order = orderResult.rows[0]!;
    return {
      id: order.id as string,
      user_id: order.user_id as string,
      restaurant_id: order.restaurant_id as string,
      restaurant_name: target.restaurant_name,
      items_snapshot: order.items_snapshot as CartItemDTO[],
      total_amount: Number(order.total_amount),
      status: order.status as OrderStatus,
      eta_mins: Number(order.eta_mins),
      confirmation_id: order.confirmation_id as string,
      group_share_code: (order.group_share_code as string | null) ?? undefined,
      group_mode: (order.group_mode as string | null) ?? undefined,
      group_members: Array.isArray(order.group_members) ? (order.group_members as string[]) : undefined,
      created_at: new Date(order.created_at as string).toISOString(),
      updated_at: new Date(order.updated_at as string).toISOString(),
    };
  });
}

export async function getOrderById(user: UserProfile, orderId: string): Promise<OrderRecord> {
  const { rows } = await pool.query(
    `SELECT o.id, o.user_id, o.restaurant_id, r.name AS restaurant_name,
            o.items_snapshot, o.total_amount, o.status, o.eta_mins,
            o.confirmation_id, o.created_at, o.updated_at
     FROM orders o
     JOIN restaurants r ON r.id = o.restaurant_id
     WHERE o.id = $1 AND o.user_id = $2`,
    [orderId, user.id],
  );
  const row = rows[0];
  if (!row) {
    throw new DomainError(404, "ORDER_NOT_FOUND", `Order ${orderId} not found`);
  }
  return {
    id: row.id as string,
    user_id: row.user_id as string,
    restaurant_id: row.restaurant_id as string,
    restaurant_name: row.restaurant_name as string,
    items_snapshot: row.items_snapshot as CartItemDTO[],
    total_amount: Number(row.total_amount),
    status: row.status as OrderStatus,
    eta_mins: Math.min(90, Number(row.eta_mins)),
    confirmation_id: row.confirmation_id as string,
    created_at: new Date(row.created_at as string).toISOString(),
    updated_at: new Date(row.updated_at as string).toISOString(),
  };
}

export async function listOrdersForUser(user: UserProfile): Promise<OrderRecord[]> {
  const { rows } = await pool.query(
    `SELECT o.id, o.user_id, o.restaurant_id, r.name AS restaurant_name,
            o.items_snapshot, o.total_amount, o.status, o.eta_mins,
            o.confirmation_id, o.group_share_code, o.group_mode, o.group_members,
            o.created_at, o.updated_at
     FROM orders o
     JOIN restaurants r ON r.id = o.restaurant_id
     WHERE o.user_id = $1
     ORDER BY o.created_at DESC
     LIMIT 50`,
    [user.id],
  );
  const orders: OrderRecord[] = rows.map((row) => ({
    id: row.id as string,
    user_id: row.user_id as string,
    restaurant_id: row.restaurant_id as string,
    restaurant_name: row.restaurant_name as string,
    items_snapshot: row.items_snapshot as CartItemDTO[],
    total_amount: Number(row.total_amount),
    status: row.status as OrderStatus,
    eta_mins: Math.min(90, Number(row.eta_mins)),
    confirmation_id: row.confirmation_id as string,
    group_share_code: (row.group_share_code as string | null) ?? undefined,
    group_mode: (row.group_mode as string | null) ?? undefined,
    group_members: Array.isArray(row.group_members) ? (row.group_members as string[]) : undefined,
    created_at: new Date(row.created_at as string).toISOString(),
    updated_at: new Date(row.updated_at as string).toISOString(),
  }));

  // Enrich group orders (confirmation_id starts with grp_<CODE>_) with mode & member names
  const codes = Array.from(
    new Set(
      orders
        .filter((o) => o.confirmation_id?.startsWith("grp_"))
        .map((o) => o.confirmation_id.split("_")[1]?.toUpperCase() ?? "")
        .filter(Boolean),
    ),
  );
  if (codes.length > 0) {
    try {
      const grpMeta = await pool.query(
        `SELECT g.share_code, g.mode, ARRAY_AGG(gm.display_name ORDER BY gm.joined_at ASC) AS member_names
         FROM group_orders g
         LEFT JOIN group_members gm ON gm.group_order_id = g.id
         WHERE g.share_code = ANY($1::text[])
         GROUP BY g.share_code, g.mode`,
        [codes],
      );
      const byCode = new Map<string, { mode: string; members: string[] }>();
      for (const r of grpMeta.rows) {
        byCode.set(String(r.share_code).toUpperCase(), {
          mode: String(r.mode) === "OPEN" ? "Multi" : "Single",
          members: Array.isArray(r.member_names) ? r.member_names.filter(Boolean).map(String) : [],
        });
      }
      for (const o of orders) {
        if (o.group_share_code) continue;
        if (!o.confirmation_id?.startsWith("grp_")) continue;
        const code = o.confirmation_id.split("_")[1]?.toUpperCase() ?? "";
        const meta = byCode.get(code);
        if (code) {
          o.group_share_code = code;
          o.group_mode = meta?.mode ?? "Group";
          o.group_members = meta?.members ?? [];
        }
      }
    } catch {
      // non-fatal enrichment failure
    }
  }
  return orders;
}

export async function cancelOrder(user: UserProfile, orderId: string): Promise<OrderRecord> {
  return withTransaction(async (client) => {
    const existing = await client.query(
      `SELECT id, status FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [orderId, user.id],
    );
    const row = existing.rows[0];
    if (!row) {
      throw new DomainError(404, "ORDER_NOT_FOUND", `Order ${orderId} not found`);
    }
    const status = row.status as OrderStatus;
    if (status !== "PLACED" && status !== "ACCEPTED") {
      throw new DomainError(
        409,
        "CANNOT_CANCEL_ORDER",
        `Order can only be cancelled while PLACED or ACCEPTED (current status: ${status}).`,
      );
    }

    await client.query(
      `UPDATE orders SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1 AND user_id = $2`,
      [orderId, user.id],
    );

    const updated = await client.query(
      `SELECT o.id, o.user_id, o.restaurant_id, r.name AS restaurant_name,
              o.items_snapshot, o.total_amount, o.status, o.eta_mins,
              o.confirmation_id, o.created_at, o.updated_at
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.id = $1 AND o.user_id = $2`,
      [orderId, user.id],
    );
    const r = updated.rows[0]!;
    return {
      id: r.id as string,
      user_id: r.user_id as string,
      restaurant_id: r.restaurant_id as string,
      restaurant_name: r.restaurant_name as string,
      items_snapshot: r.items_snapshot as CartItemDTO[],
      total_amount: Number(r.total_amount),
      status: r.status as OrderStatus,
      eta_mins: Number(r.eta_mins),
      confirmation_id: r.confirmation_id as string,
      created_at: new Date(r.created_at as string).toISOString(),
      updated_at: new Date(r.updated_at as string).toISOString(),
    };
  });
}

export async function advanceOrderStatus(
  userId: string,
  orderId: string,
  targetStatus: OrderStatus,
): Promise<OrderStatus | null> {
  const { rows } = await pool.query(
    `UPDATE orders
     SET status = $3, updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND status NOT IN ('DELIVERED', 'CANCELLED')
     RETURNING status`,
    [orderId, userId, targetStatus],
  );
  return rows[0] ? (rows[0].status as OrderStatus) : null;
}
