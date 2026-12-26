import crypto from "node:crypto";
import { pool, withTransaction } from "../db/pool.js";
import {
  DomainError,
  getCart,
  getRestaurantMenu,
  type CartDTO,
  type OrderRecord,
  type UserProfile,
} from "./commerce.js";
import {
  calculateEtaMins,
  computeCartHash,
  findAllergenConflicts,
  isDietCompatible,
  normalizeAllergens,
  resolveCityCoords,
  strictestDiet,
  unionAllergens,
  type DishDiet,
  type UserDiet,
} from "./guardrails.js";

export type GroupMode = "LOCKED" | "OPEN";

export interface GroupMemberDTO {
  id: string;
  display_name: string;
  diet: UserDiet;
  allergens: string[];
  joined_at: string;
  is_host: boolean;
}

export interface GroupItemDTO {
  id: string;
  member_id: string;
  member_name: string;
  restaurant_id: string;
  restaurant_name: string;
  dish_id: string;
  dish_name: string;
  price: number;
  quantity: number;
  line_total: number;
}

export interface GroupRestaurantBagDTO {
  restaurant_id: string;
  restaurant_name: string;
  subtotal: number;
  item_count: number;
  items: GroupItemDTO[];
}

export interface GroupOrderRecord {
  id: string;
  share_code: string;
  city: string;
  mode: GroupMode;
  restaurant_id: string | null;
  restaurant_name: string | null;
  host_user_id: string;
  is_host: boolean;
  status: string;
  members: GroupMemberDTO[];
  items: GroupItemDTO[];
  restaurants: GroupRestaurantBagDTO[];
  total_amount: number;
  strictest_diet: UserDiet;
  union_allergens: string[];
  safe_dish_count?: number;
  safe_dishes?: Array<{
    id: string;
    name: string;
    price: number;
    diet: string;
    is_jain: boolean;
    spice_level: number;
  }>;
}

export async function createGroupOrder(
  host: UserProfile,
  city?: string,
  restaurantId?: string,
  mode: GroupMode = "LOCKED",
): Promise<GroupOrderRecord> {
  const shareCode = crypto.randomBytes(4).toString("hex").toUpperCase();
  const groupCity = city?.trim() || host.city;
  const cleanMode: GroupMode = mode === "OPEN" ? "OPEN" : "LOCKED";
  const cleanRestaurantId =
    cleanMode === "LOCKED" ? restaurantId?.trim().toUpperCase() || null : restaurantId?.trim().toUpperCase() || null;

  return withTransaction(async (client) => {
    const groupRes = await client.query(
      `INSERT INTO group_orders (share_code, host_user_id, restaurant_id, city, mode, status)
       VALUES ($1, $2, $3, $4, $5, 'OPEN')
       RETURNING id, share_code, city, mode, restaurant_id, status`,
      [shareCode, host.id, cleanRestaurantId, groupCity, cleanMode],
    );
    const group = groupRes.rows[0]!;

    await client.query(
      `INSERT INTO group_members (group_order_id, user_id, display_name, diet, allergens)
       VALUES ($1, $2, $3, $4, $5)`,
      [group.id, host.id, host.name || "Host", host.diet, normalizeAllergens(host.allergens)],
    );

    return buildGroupDTO(client, group.share_code as string, host.id);
  });
}

export async function joinGroupOrder(
  shareCode: string,
  displayName: string,
  diet: UserDiet,
  allergens: string[],
  userId?: string,
): Promise<GroupOrderRecord> {
  const code = shareCode.trim().toUpperCase();
  const cleanName = displayName.trim();
  if (!cleanName) {
    throw new DomainError(400, "INVALID_NAME", "displayName is required");
  }

  return withTransaction(async (client) => {
    const groupRes = await client.query(
      `SELECT id, status FROM group_orders WHERE share_code = $1 FOR UPDATE`,
      [code],
    );
    const group = groupRes.rows[0];
    if (!group) {
      throw new DomainError(404, "GROUP_NOT_FOUND", `Group ${code} not found`);
    }
    if (group.status !== "OPEN") {
      throw new DomainError(409, "GROUP_CLOSED", `Group ${code} is no longer accepting members`);
    }

    await client.query(
      `INSERT INTO group_members (group_order_id, user_id, display_name, diet, allergens)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (group_order_id, display_name)
       DO UPDATE SET diet = EXCLUDED.diet, allergens = EXCLUDED.allergens`,
      [group.id, userId ?? null, cleanName, diet, normalizeAllergens(allergens)],
    );

    return buildGroupDTO(client, code, userId);
  });
}

export async function setGroupItem(
  shareCode: string,
  memberId: string,
  dishId: string,
  quantity: number,
  viewerUserId?: string,
): Promise<GroupOrderRecord> {
  const code = shareCode.trim().toUpperCase();
  const cleanDishId = dishId.trim().toUpperCase();
  const qty = Math.round(quantity);

  return withTransaction(async (client) => {
    const groupRes = await client.query(
      `SELECT id, status, mode, restaurant_id, city FROM group_orders WHERE share_code = $1 FOR UPDATE`,
      [code],
    );
    const group = groupRes.rows[0];
    if (!group) {
      throw new DomainError(404, "GROUP_NOT_FOUND", `Group ${code} not found`);
    }
    if (group.status !== "OPEN") {
      throw new DomainError(409, "GROUP_CLOSED", `Group ${code} is locked or already placed`);
    }

    const memberRes = await client.query(
      `SELECT id, display_name, diet, allergens FROM group_members WHERE id = $1 AND group_order_id = $2`,
      [memberId, group.id],
    );
    const member = memberRes.rows[0];
    if (!member) {
      throw new DomainError(404, "MEMBER_NOT_FOUND", "Member not found in this group order");
    }

    if (qty <= 0) {
      await client.query(
        `DELETE FROM group_items WHERE group_order_id = $1 AND member_id = $2 AND dish_id = $3`,
        [group.id, memberId, cleanDishId],
      );
      return buildGroupDTO(client, code, viewerUserId);
    }

    const dishRes = await client.query(
      `SELECT d.id, d.restaurant_id, d.name, d.diet, d.is_jain, d.allergens,
              r.name AS restaurant_name, r.is_open
       FROM dishes d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.id = $1`,
      [cleanDishId],
    );
    const dish = dishRes.rows[0];
    if (!dish) {
      throw new DomainError(404, "DISH_NOT_FOUND", `Dish ${cleanDishId} not found`);
    }
    if (!dish.is_open) {
      throw new DomainError(
        409,
        "RESTAURANT_CLOSED",
        `${dish.restaurant_name} is currently closed`,
      );
    }

    const mode: GroupMode = group.mode === "OPEN" ? "OPEN" : "LOCKED";
    if (mode === "LOCKED") {
      if (group.restaurant_id && dish.restaurant_id !== group.restaurant_id) {
        throw new DomainError(
          409,
          "RESTAURANT_MISMATCH",
          `This Single-Restaurant group order is locked to ${group.restaurant_id}`,
        );
      }
      if (!group.restaurant_id) {
        // Race-safe lock on the first dish added
        await client.query(
          `UPDATE group_orders SET restaurant_id = $1, updated_at = NOW() WHERE id = $2 AND restaurant_id IS NULL`,
          [dish.restaurant_id, group.id],
        );
      }
    }

    // Per-person safety check against THIS member's own diet & allergens
    const memberDiet = member.diet as UserDiet;
    const memberAllergens = (member.allergens as string[]) ?? [];
    const dishDiet = dish.diet as DishDiet;
    if (!isDietCompatible(memberDiet, dishDiet, Boolean(dish.is_jain))) {
      throw new DomainError(
        409,
        "GROUP_DIETARY_CONFLICT",
        `${dish.name} is blocked for ${member.display_name} (${memberDiet})`,
      );
    }
    const conflicts = findAllergenConflicts(
      memberAllergens,
      (dish.allergens as string[]) ?? [],
      dishDiet,
    );
    if (conflicts.length > 0) {
      throw new DomainError(
        409,
        "GROUP_ALLERGEN_CONFLICT",
        `${dish.name} contains allergen(s) blocked for ${member.display_name}: ${conflicts.join(", ")}`,
      );
    }

    await client.query(
      `INSERT INTO group_items (group_order_id, member_id, dish_id, quantity)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (group_order_id, member_id, dish_id)
       DO UPDATE SET quantity = EXCLUDED.quantity`,
      [group.id, memberId, cleanDishId, Math.min(50, qty)],
    );

    return buildGroupDTO(client, code, viewerUserId);
  });
}

export async function checkoutGroupToHostCart(
  shareCode: string,
  host: UserProfile,
): Promise<{ group: GroupOrderRecord; cart: CartDTO }> {
  const code = shareCode.trim().toUpperCase();

  await withTransaction(async (client) => {
    const groupRes = await client.query(
      `SELECT id, host_user_id, status FROM group_orders WHERE share_code = $1 FOR UPDATE`,
      [code],
    );
    const group = groupRes.rows[0];
    if (!group) {
      throw new DomainError(404, "GROUP_NOT_FOUND", `Group ${code} not found`);
    }
    if (group.host_user_id !== host.id) {
      throw new DomainError(
        403,
        "HOST_ONLY",
        "Only the group creator (host) can load this group order to checkout.",
      );
    }
    if (group.status !== "OPEN") {
      throw new DomainError(409, "GROUP_CLOSED", `Group ${code} is not open for checkout`);
    }

    const itemsRes = await client.query(
      `SELECT dish_id, SUM(quantity)::int AS total_qty
       FROM group_items
       WHERE group_order_id = $1
       GROUP BY dish_id`,
      [group.id],
    );
    if (itemsRes.rows.length === 0) {
      throw new DomainError(400, "GROUP_EMPTY", "No dishes have been added to this group yet");
    }

    for (const row of itemsRes.rows) {
      await client.query(
        `INSERT INTO cart_items (user_id, dish_id, quantity, group_share_code, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (user_id, dish_id)
         DO UPDATE SET quantity = LEAST(50, cart_items.quantity + EXCLUDED.quantity), group_share_code = EXCLUDED.group_share_code, updated_at = NOW()`,
        [host.id, row.dish_id, Math.min(50, Number(row.total_qty)), code],
      );
    }

    await client.query(
      `UPDATE group_orders SET status = 'LOCKED', updated_at = NOW() WHERE id = $1`,
      [group.id],
    );
  });

  const group = await buildGroupDTO(pool, code, host.id);
  const cart = await getCart(host);
  return { group, cart };
}

/**
 * Transactional multi-restaurant placement: creates one live-tracked order per restaurant
 * in the group bag, marks the group as PLACED, and returns all created orders.
 */
export async function placeAllGroupOrders(
  shareCode: string,
  host: UserProfile,
): Promise<{ group: GroupOrderRecord; orders: OrderRecord[] }> {
  const code = shareCode.trim().toUpperCase();
  const userCoords = resolveCityCoords(host.city);

  const createdOrders = await withTransaction(async (client) => {
    const groupRes = await client.query(
      `SELECT id, host_user_id, status FROM group_orders WHERE share_code = $1 FOR UPDATE`,
      [code],
    );
    const group = groupRes.rows[0];
    if (!group) {
      throw new DomainError(404, "GROUP_NOT_FOUND", `Group ${code} not found`);
    }
    if (group.host_user_id !== host.id) {
      throw new DomainError(
        403,
        "HOST_ONLY",
        "Only the group creator (host) can place all restaurant orders.",
      );
    }
    if (group.status !== "OPEN") {
      throw new DomainError(409, "GROUP_CLOSED", `Group ${code} is not open for checkout`);
    }

    const itemsRes = await client.query(
      `SELECT gi.dish_id, SUM(gi.quantity)::int AS total_qty,
              d.name AS dish_name, d.price, d.diet, d.is_jain, d.allergens, d.prep_time_mins,
              d.restaurant_id, r.name AS restaurant_name, r.is_open, r.lat, r.lng
       FROM group_items gi
       JOIN dishes d ON d.id = gi.dish_id
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE gi.group_order_id = $1
       GROUP BY gi.dish_id, d.name, d.price, d.diet, d.is_jain, d.allergens, d.prep_time_mins,
                d.restaurant_id, r.name, r.is_open, r.lat, r.lng
       ORDER BY d.restaurant_id ASC, d.name ASC`,
      [group.id],
    );

    if (itemsRes.rows.length === 0) {
      throw new DomainError(400, "GROUP_EMPTY", "No dishes have been added to this group yet");
    }

    const byRestaurant = new Map<
      string,
      {
        restaurant_id: string;
        restaurant_name: string;
        lat: number;
        lng: number;
        items: Array<{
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
        }>;
      }
    >();

    for (const row of itemsRes.rows) {
      if (!row.is_open) {
        throw new DomainError(
          409,
          "RESTAURANT_CLOSED",
          `${row.restaurant_name} is closed and cannot be ordered right now.`,
        );
      }
      const rid = row.restaurant_id as string;
      const qty = Math.min(50, Number(row.total_qty));
      const price = Number(row.price);
      const entry = byRestaurant.get(rid) ?? {
        restaurant_id: rid,
        restaurant_name: row.restaurant_name as string,
        lat: Number(row.lat),
        lng: Number(row.lng),
        items: [],
      };
      entry.items.push({
        dish_id: row.dish_id as string,
        name: row.dish_name as string,
        restaurant_id: rid,
        restaurant_name: row.restaurant_name as string,
        restaurant_is_open: true,
        price,
        quantity: qty,
        line_total: price * qty,
        diet: row.diet as DishDiet,
        is_jain: Boolean(row.is_jain),
        allergens: (row.allergens as string[]) ?? [],
        prep_time_mins: Number(row.prep_time_mins),
      });
      byRestaurant.set(rid, entry);
    }

    const orders: OrderRecord[] = [];

    for (const rest of byRestaurant.values()) {
      const totalAmount = rest.items.reduce((s, i) => s + i.line_total, 0);
      const maxPrep = Math.max(...rest.items.map((i) => i.prep_time_mins), 15);
      const etaMins = calculateEtaMins(maxPrep, userCoords.lat, userCoords.lng, rest.lat, rest.lng);
      const confirmationId = `grp_${code.toLowerCase()}_${crypto.randomBytes(6).toString("hex")}`;
      const cartHash = computeCartHash(
        rest.items.map((i) => ({ dish_id: i.dish_id, quantity: i.quantity, unit_price: i.price })),
      );

      await client.query(
        `INSERT INTO confirmations (id, user_id, restaurant_id, cart_hash, total_amount, reconfirmed, used, expires_at)
         VALUES ($1, $2, $3, $4, $5, TRUE, TRUE, NOW() + INTERVAL '10 minutes')`,
        [confirmationId, host.id, rest.restaurant_id, cartHash, totalAmount],
      );

      const orderRes = await client.query(
        `INSERT INTO orders (user_id, restaurant_id, items_snapshot, total_amount, status, eta_mins, confirmation_id)
         VALUES ($1, $2, $3::jsonb, $4, 'PLACED', $5, $6)
         RETURNING id, restaurant_id, items_snapshot, total_amount, status, eta_mins, confirmation_id, created_at, updated_at`,
        [host.id, rest.restaurant_id, JSON.stringify(rest.items), totalAmount, etaMins, confirmationId],
      );
      const row = orderRes.rows[0]!;
      orders.push({
        id: row.id as string,
        user_id: host.id,
        restaurant_id: row.restaurant_id as string,
        restaurant_name: rest.restaurant_name,
        items_snapshot: rest.items,
        total_amount: Number(row.total_amount),
        status: row.status as OrderRecord["status"],
        eta_mins: Number(row.eta_mins),
        confirmation_id: row.confirmation_id as string,
        created_at: new Date(row.created_at as string).toISOString(),
        updated_at: new Date(row.updated_at as string).toISOString(),
      });
    }

    await client.query(
      `UPDATE group_orders SET status = 'PLACED', updated_at = NOW() WHERE id = $1`,
      [group.id],
    );

    return orders;
  });

  const group = await buildGroupDTO(pool, code, host.id);
  return { group, orders: createdOrders };
}

async function buildGroupDTO(
  client: { query: typeof pool.query },
  shareCode: string,
  viewerUserId?: string,
  menuRestaurantId?: string,
): Promise<GroupOrderRecord> {
  const code = shareCode.trim().toUpperCase();
  const groupRes = await client.query(
    `SELECT g.id, g.share_code, g.city, g.mode, g.restaurant_id, g.host_user_id, g.status, r.name AS restaurant_name
     FROM group_orders g
     LEFT JOIN restaurants r ON r.id = g.restaurant_id
     WHERE g.share_code = $1`,
    [code],
  );
  const group = groupRes.rows[0];
  if (!group) {
    throw new DomainError(404, "GROUP_NOT_FOUND", `Group ${code} not found`);
  }

  const hostUserId = group.host_user_id as string;
  const mode: GroupMode = group.mode === "OPEN" ? "OPEN" : "LOCKED";

  const membersRes = await client.query(
    `SELECT id, user_id, display_name, diet, allergens, joined_at
     FROM group_members
     WHERE group_order_id = $1
     ORDER BY joined_at ASC`,
    [group.id],
  );

  const members: GroupMemberDTO[] = membersRes.rows.map((m) => ({
    id: m.id as string,
    display_name: m.display_name as string,
    diet: m.diet as UserDiet,
    allergens: (m.allergens as string[]) ?? [],
    joined_at: new Date(m.joined_at as string).toISOString(),
    is_host: m.user_id === hostUserId,
  }));

  const itemsRes = await client.query(
    `SELECT gi.id, gi.member_id, gm.display_name AS member_name,
            d.restaurant_id, r.name AS restaurant_name,
            gi.dish_id, d.name AS dish_name, d.price, gi.quantity
     FROM group_items gi
     JOIN group_members gm ON gm.id = gi.member_id
     JOIN dishes d ON d.id = gi.dish_id
     JOIN restaurants r ON r.id = d.restaurant_id
     WHERE gi.group_order_id = $1
     ORDER BY r.name ASC, gm.joined_at ASC, gi.created_at ASC`,
    [group.id],
  );

  const items: GroupItemDTO[] = itemsRes.rows.map((row) => {
    const price = Number(row.price);
    const quantity = Number(row.quantity);
    return {
      id: row.id as string,
      member_id: row.member_id as string,
      member_name: row.member_name as string,
      restaurant_id: row.restaurant_id as string,
      restaurant_name: row.restaurant_name as string,
      dish_id: row.dish_id as string,
      dish_name: row.dish_name as string,
      price,
      quantity,
      line_total: price * quantity,
    };
  });

  const restMap = new Map<string, GroupRestaurantBagDTO>();
  for (const item of items) {
    const existing = restMap.get(item.restaurant_id) ?? {
      restaurant_id: item.restaurant_id,
      restaurant_name: item.restaurant_name,
      subtotal: 0,
      item_count: 0,
      items: [],
    };
    existing.items.push(item);
    existing.subtotal += item.line_total;
    existing.item_count += item.quantity;
    restMap.set(item.restaurant_id, existing);
  }
  const restaurants = Array.from(restMap.values());

  const totalAmount = items.reduce((sum, item) => sum + item.line_total, 0);
  const combinedDiet = strictestDiet(members.map((m) => m.diet));
  const combinedAllergens = unionAllergens(members.map((m) => m.allergens));

  const dto: GroupOrderRecord = {
    id: group.id as string,
    share_code: group.share_code as string,
    city: group.city as string,
    mode,
    restaurant_id: (group.restaurant_id as string | null) ?? null,
    restaurant_name: (group.restaurant_name as string | null) ?? null,
    host_user_id: hostUserId,
    is_host: Boolean(viewerUserId && viewerUserId === hostUserId),
    status: group.status as string,
    members,
    items,
    restaurants,
    total_amount: totalAmount,
    strictest_diet: combinedDiet,
    union_allergens: combinedAllergens,
  };

  const targetMenuRest =
    menuRestaurantId?.trim().toUpperCase() ||
    (group.restaurant_id as string | null) ||
    undefined;

  if (targetMenuRest) {
    const syntheticProfile: UserProfile = {
      id: viewerUserId ?? "00000000-0000-0000-0000-000000000000",
      email: "group@twiggy.local",
      name: "Group Policy",
      address: group.city as string,
      city: group.city as string,
      diet: combinedDiet,
      allergens: combinedAllergens,
      budget: null,
      is_eval_user: false,
    };
    const menu = await getRestaurantMenu(syntheticProfile, targetMenuRest);
    const safe = menu.dishes.filter((d) => d.safeForUser);
    dto.safe_dish_count = safe.length;
    dto.safe_dishes = safe.slice(0, 24).map((d) => ({
      id: d.id,
      name: d.name,
      price: d.price,
      diet: d.diet,
      is_jain: d.is_jain,
      spice_level: d.spice_level,
    }));
  }

  return dto;
}


export async function switchGroupRestaurant(
  shareCode: string,
  host: UserProfile,
  restaurantId: string,
  keepExisting = true,
): Promise<GroupOrderRecord> {
  const code = shareCode.trim().toUpperCase();
  const targetRestId = restaurantId.trim().toUpperCase();

  await withTransaction(async (client) => {
    const groupRes = await client.query(
      `SELECT id, host_user_id, status, mode, restaurant_id FROM group_orders WHERE share_code = $1 FOR UPDATE`,
      [code],
    );
    const group = groupRes.rows[0];
    if (!group) {
      throw new DomainError(404, "GROUP_NOT_FOUND", `Group ${code} not found`);
    }
    if (group.host_user_id !== host.id) {
      throw new DomainError(403, "HOST_ONLY", "Only the group host can change the restaurant.");
    }
    if (group.status !== "OPEN") {
      throw new DomainError(409, "GROUP_CLOSED", `Group ${code} is no longer open for editing.`);
    }

    const restRes = await client.query(
      `SELECT id, name, is_open FROM restaurants WHERE id = $1`,
      [targetRestId],
    );
    const rest = restRes.rows[0];
    if (!rest) {
      throw new DomainError(404, "RESTAURANT_NOT_FOUND", `Restaurant ${targetRestId} not found`);
    }
    if (!rest.is_open) {
      throw new DomainError(409, "RESTAURANT_CLOSED", `${rest.name} is currently closed`);
    }

    const countRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM group_items WHERE group_order_id = $1`,
      [group.id],
    );
    const hasItems = Number(countRes.rows[0]?.cnt ?? 0) > 0;

    if (!keepExisting && hasItems) {
      await client.query(`DELETE FROM group_items WHERE group_order_id = $1`, [group.id]);
    }

    // If keeping existing items from a previous restaurant while switching, unlock to OPEN so both work seamlessly
    const nextMode: GroupMode =
      keepExisting && hasItems && group.restaurant_id && group.restaurant_id !== targetRestId
        ? "OPEN"
        : (group.mode === "OPEN" ? "OPEN" : "LOCKED");

    await client.query(
      `UPDATE group_orders SET restaurant_id = $1, mode = $2, updated_at = NOW() WHERE id = $3`,
      [targetRestId, nextMode, group.id],
    );
  });

  return buildGroupDTO(pool, code, host.id, targetRestId);
}

export async function getGroupOrder(
  shareCode: string,
  viewerUserId?: string,
  menuRestaurantId?: string,
): Promise<GroupOrderRecord> {
  return buildGroupDTO(pool, shareCode, viewerUserId, menuRestaurantId);
}
