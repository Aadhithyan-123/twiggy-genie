import { Router } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { createGroupOrder, getGroupOrder, joinGroupOrder } from "../services/groups.js";

const CreateGroupSchema = z.object({
  city: z.string().min(1).optional(),
  restaurantId: z.string().min(1).optional(),
});

const JoinGroupSchema = z.object({
  displayName: z.string().min(1).max(60),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string()).default([]),
});

export const groupsRouter = Router();

groupsRouter.post("/groups", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = CreateGroupSchema.parse(req.body ?? {});
    const group = await createGroupOrder(req.user!, body.city, body.restaurantId);
    res.status(201).json({ group, share_path: `/group/${group.share_code}` });
  } catch (err) {
    next(err);
  }
});

groupsRouter.get("/groups/:shareCode", async (req, res, next) => {
  try {
    const group = await getGroupOrder(String(req.params.shareCode));
    res.json({ group });
  } catch (err) {
    next(err);
  }
});

groupsRouter.post("/groups/:shareCode/join", async (req, res, next) => {
  try {
    const body = JoinGroupSchema.parse(req.body);
    const group = await joinGroupOrder(
      String(req.params.shareCode),
      body.displayName,
      body.diet,
      body.allergens,
    );
    res.json({ group });
  } catch (err) {
    next(err);
  }
});
