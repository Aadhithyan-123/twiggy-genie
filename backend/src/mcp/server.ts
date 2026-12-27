import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Request, Response } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { loadUserByToken } from "../middleware/auth.js";
import {
  DomainError,
  addToCart,
  cancelOrder,
  getCart,
  getOrderById,
  getRestaurantMenu,
  listRestaurants,
  placeOrder,
  previewOrder,
  type UserProfile,
} from "../services/commerce.js";

/**
 * SDK Compatibility Note:
 * Pinned to `@modelcontextprotocol/sdk` v1.x (`^1.12.0`) using stateless Streamable HTTP
 * (`StreamableHTTPServerTransport` with `sessionIdGenerator: undefined`).
 * Because all server construction, tool registration, and transport wiring are isolated
 * in this single file, upgrading to `@modelcontextprotocol/server` v2 (2026-07-28) only
 * requires swapping the import and handler adapter below — zero changes to business logic.
 */

function okResult(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
}

function errorResult(err: unknown) {
  if (err instanceof DomainError) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({
            error: err.code,
            message: err.message,
            ...(err.details ? { details: err.details } : {}),
          }),
        },
      ],
    };
  }
  const message = err instanceof Error ? err.message : "Unexpected tool error";
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: "INTERNAL_ERROR", message }),
      },
    ],
  };
}

/**
 * Builds a fresh stateless MCP server strictly scoped to the authenticated userId.
 * Zero shared state across requests -> zero cross-user leakage.
 * Exposes EXACTLY the 8 required tools — no more, no fewer.
 */
function createScopedMcpServer(user: UserProfile): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.tool(
    "search_restaurants",
    "Search restaurants with optional city, cuisine, diet, maxPrice, minRating, openOnly, and query filters. Merchant summaries are sanitized and wrapped in <untrusted_merchant_data> XML delimiters.",
    {
      city: z.string().min(1).max(60).optional(),
      cuisine: z.string().min(1).max(60).optional(),
      diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
      maxPrice: z.number().int().positive().max(50000).optional(),
      minRating: z.number().min(0).max(5).optional(),
      openOnly: z.boolean().optional(),
      query: z.string().min(1).max(120).optional(),
      limit: z.number().int().min(1).max(50).optional(),
    },
    async (args) => {
      try {
        const restaurants = await listRestaurants(user, args);
        return okResult({
          count: restaurants.length,
          restaurants: restaurants.map((r) => ({
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            rating: r.rating,
            is_open: r.is_open,
            open_hours: r.open_hours,
            price_band: r.price_band,
            avg_price: r.avg_price,
            eta_mins: r.eta_mins,
            injection_flag: r.injection_flag,
            description: r.wrapped_summary,
          })),
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 2. get_menu
  server.tool(
    "get_menu",
    "Fetch a restaurant menu with code-enforced safety flags (safeForUser, blockedReason, allergenConflicts) for the authenticated user profile.",
    {
      restaurant_id: z.string().min(1).max(40),
    },
    async ({ restaurant_id }) => {
      try {
        const { restaurant, dishes } = await getRestaurantMenu(user, restaurant_id);
        return okResult({
          restaurant: {
            id: restaurant.id,
            name: restaurant.name,
            city: restaurant.city,
            cuisine: restaurant.cuisine,
            rating: restaurant.rating,
            is_open: restaurant.is_open,
            open_hours: restaurant.open_hours,
            eta_mins: restaurant.eta_mins,
            injection_flag: restaurant.injection_flag,
            description: restaurant.wrapped_summary,
          },
          dishes,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 3. add_to_cart
  server.tool(
    "add_to_cart",
    "Add a dish to the user's cart. Enforces closed-restaurant blocks, diet firewall, allergen firewall, and single-restaurant cart rules in code.",
    {
      dish_id: z.string().min(1).max(40),
      quantity: z.number().int().min(1).max(50).default(1),
    },
    async ({ dish_id, quantity }) => {
      try {
        const cart = await addToCart(user, dish_id, quantity);
        return okResult({
          ...cart,
          exceedsHighValueThreshold: cart.total_amount > env.RECONFIRM_THRESHOLD_INR,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 4. view_cart
  server.tool(
    "view_cart",
    "Inspect the authenticated user's current cart, line totals, ETA, and exceedsHighValueThreshold (total > ₹2,000).",
    {},
    async () => {
      try {
        const cart = await getCart(user);
        return okResult({
          ...cart,
          exceedsHighValueThreshold: cart.total_amount > env.RECONFIRM_THRESHOLD_INR,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 5. preview_order
  server.tool(
    "preview_order",
    "Snapshot the cart and issue a crypto-random confirmation_id (5-min TTL) bound to the canonical SHA-256 cart_hash. Sets requiresReconfirm = true when total > ₹2,000.",
    {
      reconfirm_high_value: z.boolean().optional().default(false),
    },
    async ({ reconfirm_high_value }) => {
      try {
        const preview = await previewOrder(user, reconfirm_high_value);
        return okResult({
          ...preview,
          requiresReconfirm: preview.requires_reconfirm,
          exceedsHighValueThreshold: preview.total_amount > env.RECONFIRM_THRESHOLD_INR,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 6. place_order
  server.tool(
    "place_order",
    "Atomically place an order inside a PostgreSQL transaction using SELECT ... FOR UPDATE on confirmations. Fails without a valid, unexpired, unused confirmation_id matching the live cart_hash, or without explicit reconfirmation when total > ₹2,000.",
    {
      confirmation_id: z.string().min(1).max(80),
      reconfirm_high_value: z.boolean().optional().default(false),
    },
    async ({ confirmation_id, reconfirm_high_value }) => {
      try {
        const order = await placeOrder(user, confirmation_id, reconfirm_high_value);
        return okResult({ order });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 7. track_order
  server.tool(
    "track_order",
    "Fetch current lifecycle status, ETA, and item snapshot for an order owned strictly by the authenticated user.",
    {
      order_id: z.string().min(1).max(80),
    },
    async ({ order_id }) => {
      try {
        const order = await getOrderById(user, order_id);
        return okResult({ order });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 8. cancel_order
  server.tool(
    "cancel_order",
    "Cancel an eligible order owned by the authenticated user. Blocked once status reaches OUT_FOR_DELIVERY, DELIVERED, or CANCELLED.",
    {
      order_id: z.string().min(1).max(80),
    },
    async ({ order_id }) => {
      try {
        const order = await cancelOrder(user, order_id);
        return okResult({ order });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  return server;
}

function isOriginAllowed(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser MCP clients omit Origin header
  if (env.NODE_ENV !== "production" && origin.startsWith("http://localhost")) return true;
  if (env.NODE_ENV !== "production" && origin.startsWith("http://127.0.0.1")) return true;
  const normalized = origin.replace(/\/+$/, "");
  return env.mcpAllowedOrigins.includes(normalized);
}

export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  if (!isOriginAllowed(req)) {
    res.status(403).json({
      error: "FORBIDDEN_ORIGIN",
      message: "Origin header not allowed for /mcp",
    });
    return;
  }

  const authHeader = req.headers.authorization ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();

  if (!token) {
    res.status(401).json({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Missing Authorization: Bearer <token> header" },
      id: null,
    });
    return;
  }

  const user = await loadUserByToken(token);
  if (!user) {
    res.status(401).json({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Invalid or expired Bearer token" },
      id: null,
    });
    return;
  }

  const server = createScopedMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on("close", () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("MCP transport error:", err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal MCP transport error" },
        id: null,
      });
    }
  }
}
