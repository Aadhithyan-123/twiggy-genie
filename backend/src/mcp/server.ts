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
 * Creates a fresh stateless MCP server instance scoped strictly to the authenticated user.
 * Registers EXACTLY the 8 required tools — no more, no fewer.
 */
function createScopedMcpServer(user: UserProfile): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.tool(
    "search_restaurants",
    "Search restaurants with optional city, cuisine, diet, maxPrice, minRating, openOnly, and query filters. Returns wrapped safe summaries and deterministic ETAs.",
    {
      city: z.string().optional(),
      cuisine: z.string().optional(),
      diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
      maxPrice: z.number().int().positive().optional(),
      minRating: z.number().min(0).max(5).optional(),
      openOnly: z.boolean().optional(),
      query: z.string().optional(),
      limit: z.number().int().min(1).max(50).optional(),
    },
    async (args) => {
      try {
        const restaurants = await listRestaurants(user, args);
        return okResult({ count: restaurants.length, restaurants });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 2. get_menu
  server.tool(
    "get_menu",
    "Fetch a restaurant menu with per-dish safety flags (safeForUser, blockedReason, allergenConflicts) for the authenticated user profile.",
    {
      restaurant_id: z.string().min(1),
    },
    async ({ restaurant_id }) => {
      try {
        const menu = await getRestaurantMenu(user, restaurant_id);
        return okResult(menu);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 3. add_to_cart
  server.tool(
    "add_to_cart",
    "Add a dish to the user's cart. Enforces closed-restaurant blocks, diet firewall, allergen firewall, and single-restaurant cart rules.",
    {
      dish_id: z.string().min(1),
      quantity: z.number().int().min(1).max(50).default(1),
    },
    async ({ dish_id, quantity }) => {
      try {
        const cart = await addToCart(user, dish_id, quantity);
        return okResult(cart);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 4. view_cart
  server.tool(
    "view_cart",
    "Inspect the authenticated user's current cart, line totals, ETA, and whether high-value reconfirmation (> ₹2,000) is required.",
    {},
    async () => {
      try {
        const cart = await getCart(user);
        return okResult(cart);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 5. preview_order
  server.tool(
    "preview_order",
    "Snapshot the cart and generate a short-lived confirmation_id (SHA-256 cart hash). Must be called before place_order.",
    {
      reconfirm_high_value: z.boolean().optional().default(false),
    },
    async ({ reconfirm_high_value }) => {
      try {
        const preview = await previewOrder(user, reconfirm_high_value);
        return okResult(preview);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // 6. place_order
  server.tool(
    "place_order",
    "Atomically place an order using a valid, unexpired, unused confirmation_id from preview_order. Locks the confirmation row with SELECT ... FOR UPDATE.",
    {
      confirmation_id: z.string().min(1),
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
    "Fetch current status, ETA, and snapshot for an order owned by the authenticated user.",
    {
      order_id: z.string().min(1),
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
    "Cancel an eligible order owned by the authenticated user (blocked after OUT_FOR_DELIVERY/DELIVERED).",
    {
      order_id: z.string().min(1),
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
  return env.mcpAllowedOrigins.includes(origin);
}

export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  if (!isOriginAllowed(req)) {
    res.status(403).json({ error: "FORBIDDEN_ORIGIN", message: "Origin not allowed for /mcp" });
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

  // Stateless Streamable HTTP transport: fresh server + transport per request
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
