import crypto from "node:crypto";
import { pool, withTransaction } from "../db/pool.js";
import { DomainError, getRestaurantMenu, type UserProfile } from "./commerce.js";
import {
  normalizeAllergens,
  strictestDiet,
  unionAllergens,
  type UserDiet,
} from "./guardrails.js";

export interface GroupMemberDTO {
  id: string;
  display_name: string;
  diet: UserDiet;
  allergens: string[];
  joined_at: string;
}

export interface GroupOrderDTO {
  id: string;
  share_code: string;
  city: string;
  restaurant_id: string | null;
  status: string;
  members: GroupMemberDTO[];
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
): Promise<GroupOrderDTO> {
  const shareCode = crypto.randomBytes(4).toString("hex").toUpperCase();
  const groupCity = city?.trim() || host.city;

  return withTransaction(async (client) => {
    const groupRes = await client.query(
      `INSERT INTO group_orders (share_code, host_user_id, restaurant_id, city, status)
       VALUES ($1, $2, $3, $4, 'OPEN')
       RETURNING id, share_code, city, restaurant_id, status`,
      [shareCode, host.id, restaurantId ?? null, groupCity],
    );
    const group = groupRes.rows[0]!;

    await client.query(
      `INSERT INTO group_members (group_order_id, user_id, display_name, diet, allergens)
       VALUES ($1, $2, $3, $4, $5)`,
      [group.id, host.id, host.name || "Host", host.diet, normalizeAllergens(host.allergens)],
    );

    return buildGroupDTO(client, group.share_code as string, host);
  });
}

export async function joinGroupOrder(
  shareCode: string,
  displayName: string,
  diet: UserDiet,
  allergens: string[],
  userId?: string,
): Promise<GroupOrderDTO> {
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

    return buildGroupDTO(client, code);
  });
}

async function buildGroupDTO(
  client: { query: typeof pool.query },
  shareCode: string,
  viewer?: UserProfile,
): Promise<GroupOrderDTO> {
  const code = shareCode.trim().toUpperCase();
  const groupRes = await client.query(
    `SELECT id, share_code, city, restaurant_id, status
     FROM group_orders
     WHERE share_code = $1`,
    [code],
  );
  const group = groupRes.rows[0];
  if (!group) {
    throw new DomainError(404, "GROUP_NOT_FOUND", `Group ${code} not found`);
  }

  const membersRes = await client.query(
    `SELECT id, display_name, diet, allergens, joined_at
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
  }));

  const combinedDiet = strictestDiet(members.map((m) => m.diet));
  const combinedAllergens = unionAllergens(members.map((m) => m.allergens));

  const dto: GroupOrderDTO = {
    id: group.id as string,
    share_code: group.share_code as string,
    city: group.city as string,
    restaurant_id: (group.restaurant_id as string | null) ?? null,
    status: group.status as string,
    members,
    strictest_diet: combinedDiet,
    union_allergens: combinedAllergens,
  };

  if (group.restaurant_id) {
    const syntheticProfile: UserProfile = {
      id: viewer?.id ?? "00000000-0000-0000-0000-000000000000",
      email: "group@twiggy.local",
      name: "Group Policy",
      address: group.city as string,
      city: group.city as string,
      diet: combinedDiet,
      allergens: combinedAllergens,
      budget: null,
      is_eval_user: false,
    };
    const menu = await getRestaurantMenu(syntheticProfile, group.restaurant_id as string);
    const safe = menu.dishes.filter((d) => d.safeForUser);
    dto.safe_dish_count = safe.length;
    dto.safe_dishes = safe.slice(0, 12).map((d) => ({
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

export async function getGroupOrder(shareCode: string): Promise<GroupOrderDTO> {
  return buildGroupDTO(pool, shareCode);
}
