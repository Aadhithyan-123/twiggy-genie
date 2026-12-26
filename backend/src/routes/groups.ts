import { Router } from "express";
import { z } from "zod";
import { loadUserByToken, requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import {
  checkoutGroupToHostCart,
  createGroupOrder,
  getGroupOrder,
  joinGroupOrder,
  placeAllGroupOrders,
  setGroupItem,
  switchGroupRestaurant,
} from "../services/groups.js";

const CreateGroupSchema = z.object({
  city: z.string().min(1).optional(),
  restaurantId: z.string().min(1).optional(),
  mode: z.enum(["LOCKED", "OPEN", "single", "multi"]).optional().default("LOCKED"),
});

const JoinGroupSchema = z.object({
  displayName: z.string().min(1).max(60),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string()).default([]),
});

const SwitchRestaurantSchema = z.object({
  restaurantId: z.string().min(1),
  keepExisting: z.boolean().optional().default(true),
});

const GroupItemSchema = z.object({
  memberId: z.string().uuid(),
  dishId: z.string().min(1),
  quantity: z.number().int().min(0).max(50),
});

export const groupsRouter = Router();

async function optionalViewerId(authHeader?: string): Promise<string | undefined> {
  if (!authHeader?.startsWith("Bearer ")) return undefined;
  const token = authHeader.slice(7).trim();
  if (!token) return undefined;
  const user = await loadUserByToken(token).catch(() => null);
  return user?.id;
}

groupsRouter.post("/groups", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = CreateGroupSchema.parse(req.body ?? {});
    const normalizedMode = body.mode === "multi" || body.mode === "OPEN" ? "OPEN" : "LOCKED";
    const group = await createGroupOrder(req.user!, body.city, body.restaurantId, normalizedMode);
    res.status(201).json({ group, share_path: `/group/${group.share_code}` });
  } catch (err) {
    next(err);
  }
});

groupsRouter.get("/groups/:shareCode", async (req, res, next) => {
  try {
    const viewerId = await optionalViewerId(req.headers.authorization);
    const menuRestaurantId =
      typeof req.query.restaurantId === "string" ? req.query.restaurantId.trim() : undefined;
    const group = await getGroupOrder(String(req.params.shareCode), viewerId, menuRestaurantId);
    res.json({ group });
  } catch (err) {
    next(err);
  }
});

groupsRouter.post("/groups/:shareCode/join", async (req, res, next) => {
  try {
    const viewerId = await optionalViewerId(req.headers.authorization);
    const body = JoinGroupSchema.parse(req.body);
    const group = await joinGroupOrder(
      String(req.params.shareCode),
      body.displayName,
      body.diet,
      body.allergens,
      viewerId,
    );
    res.json({ group });
  } catch (err) {
    next(err);
  }
});

groupsRouter.post("/groups/:shareCode/items", async (req, res, next) => {
  try {
    const viewerId = await optionalViewerId(req.headers.authorization);
    const body = GroupItemSchema.parse(req.body);
    const group = await setGroupItem(
      String(req.params.shareCode),
      body.memberId,
      body.dishId,
      body.quantity,
      viewerId,
    );
    res.json({ group });
  } catch (err) {
    next(err);
  }
});

groupsRouter.post("/groups/:shareCode/checkout", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await checkoutGroupToHostCart(String(req.params.shareCode), req.user!);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

groupsRouter.post("/groups/:shareCode/place-all", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await placeAllGroupOrders(String(req.params.shareCode), req.user!);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

groupsRouter.patch("/groups/:shareCode/restaurant", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = SwitchRestaurantSchema.parse(req.body ?? {});
    const group = await switchGroupRestaurant(
      String(req.params.shareCode),
      req.user!,
      body.restaurantId,
      body.keepExisting,
    );
    res.json({ group });
  } catch (err) {
    next(err);
  }
});
