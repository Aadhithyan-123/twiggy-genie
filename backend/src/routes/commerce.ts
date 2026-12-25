import { Router } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import {
  addToCart,
  clearCart,
  getCart,
  getRestaurantMenu,
  listRestaurants,
  removeFromCart,
  updateCartItemQuantity,
} from "../services/commerce.js";

const RestaurantQuerySchema = z.object({
  city: z.string().optional(),
  cuisine: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  maxPrice: z.coerce.number().int().positive().optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  openOnly: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  q: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(120).optional(),
});

const AddCartSchema = z.object({
  dishId: z.string().min(1).optional(),
  dish_id: z.string().min(1).optional(),
  quantity: z.number().int().min(1).max(50).default(1),
});

const UpdateCartSchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

export const commerceRouter = Router();

commerceRouter.use(requireAuth);

commerceRouter.get("/restaurants", async (req: AuthenticatedRequest, res, next) => {
  try {
    const query = RestaurantQuerySchema.parse(req.query);
    const restaurants = await listRestaurants(req.user!, {
      city: query.city,
      cuisine: query.cuisine,
      diet: query.diet,
      maxPrice: query.maxPrice,
      minRating: query.minRating,
      openOnly: query.openOnly,
      query: query.q,
      limit: query.limit,
    });
    res.json({ count: restaurants.length, restaurants });
  } catch (err) {
    next(err);
  }
});

commerceRouter.get("/restaurants/:id/menu", async (req: AuthenticatedRequest, res, next) => {
  try {
    const restaurantId = String(req.params.id);
    const menu = await getRestaurantMenu(req.user!, restaurantId);
    res.json(menu);
  } catch (err) {
    next(err);
  }
});

commerceRouter.get("/cart", async (req: AuthenticatedRequest, res, next) => {
  try {
    const cart = await getCart(req.user!);
    res.json(cart);
  } catch (err) {
    next(err);
  }
});

commerceRouter.post("/cart/items", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = AddCartSchema.parse(req.body);
    const dishId = body.dishId ?? body.dish_id;
    if (!dishId) {
      res.status(400).json({ error: "INVALID_DISH", message: "dish_id is required" });
      return;
    }
    const cart = await addToCart(req.user!, dishId, body.quantity);
    res.status(201).json(cart);
  } catch (err) {
    next(err);
  }
});

commerceRouter.patch("/cart/items/:dishId", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = UpdateCartSchema.parse(req.body);
    const cart = await updateCartItemQuantity(req.user!, String(req.params.dishId), body.quantity);
    res.json(cart);
  } catch (err) {
    next(err);
  }
});

commerceRouter.delete("/cart/items/:dishId", async (req: AuthenticatedRequest, res, next) => {
  try {
    const cart = await removeFromCart(req.user!, String(req.params.dishId));
    res.json(cart);
  } catch (err) {
    next(err);
  }
});

commerceRouter.delete("/cart", async (req: AuthenticatedRequest, res, next) => {
  try {
    const queryRest =
      typeof req.query.restaurantId === "string" ? req.query.restaurantId.trim() : undefined;
    const bodyRest =
      typeof req.body?.restaurantId === "string" ? req.body.restaurantId.trim() : undefined;
    const restaurantId = queryRest || bodyRest || undefined;
    const cart = await clearCart(req.user!, restaurantId);
    res.json(cart);
  } catch (err) {
    next(err);
  }
});
