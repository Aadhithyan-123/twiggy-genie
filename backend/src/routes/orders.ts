import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import {
  advanceOrderStatus,
  cancelOrder,
  getOrderById,
  listOrdersForUser,
  nextOrderStatus,
  placeOrder,
  previewOrder,
  type OrderStatus,
} from "../services/commerce.js";

const PreviewOrderSchema = z.object({
  reconfirmHighValue: z.boolean().optional().default(false),
});

const PlaceOrderSchema = z.object({
  confirmationId: z.string().min(1),
  reconfirmHighValue: z.boolean().optional().default(false),
});

export const ordersRouter = Router();

ordersRouter.use(requireAuth);

ordersRouter.post("/orders/preview", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = PreviewOrderSchema.parse(req.body ?? {});
    const preview = await previewOrder(req.user!, body.reconfirmHighValue);
    res.json(preview);
  } catch (err) {
    next(err);
  }
});

ordersRouter.post("/orders", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = PlaceOrderSchema.parse(req.body);
    const order = await placeOrder(req.user!, body.confirmationId, body.reconfirmHighValue);
    res.status(201).json({ order });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get("/orders", async (req: AuthenticatedRequest, res, next) => {
  try {
    const orders = await listOrdersForUser(req.user!);
    res.json({ count: orders.length, orders });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get("/orders/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const order = await getOrderById(req.user!, String(req.params.id));
    res.json({ order });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post("/orders/:id/cancel", async (req: AuthenticatedRequest, res, next) => {
  try {
    const order = await cancelOrder(req.user!, String(req.params.id));
    res.json({ order });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get("/orders/:id/stream", async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const orderId = String(req.params.id);
    const order = await getOrderById(user, orderId);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    let closed = false;
    let stepTimer: NodeJS.Timeout | undefined;
    let heartbeatTimer: NodeJS.Timeout | undefined;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (stepTimer) clearTimeout(stepTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (!res.writableEnded) {
        res.end();
      }
    };

    const writeEvent = (event: string, data: Record<string, unknown>) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    req.on("close", cleanup);
    res.on("close", cleanup);

    let currentStatus: OrderStatus = order.status;
    writeEvent("status", {
      order_id: order.id,
      status: currentStatus,
      eta_mins: order.eta_mins,
      timestamp: new Date().toISOString(),
    });

    if (currentStatus === "DELIVERED" || currentStatus === "CANCELLED") {
      writeEvent("done", { order_id: order.id, status: currentStatus });
      cleanup();
      return;
    }

    heartbeatTimer = setInterval(() => {
      if (!closed && !res.writableEnded) {
        res.write(": ping\n\n");
      }
    }, 15_000);

    const scheduleNext = () => {
      if (closed) return;
      stepTimer = setTimeout(async () => {
        if (closed) return;
        const nextStatus = nextOrderStatus(currentStatus);
        if (!nextStatus) {
          writeEvent("done", { order_id: order.id, status: currentStatus });
          cleanup();
          return;
        }

        try {
          const updated = await advanceOrderStatus(user.id, order.id, nextStatus);
          if (!updated) {
            const latest = await getOrderById(user, order.id);
            currentStatus = latest.status;
            writeEvent("status", {
              order_id: order.id,
              status: currentStatus,
              eta_mins: latest.eta_mins,
              timestamp: new Date().toISOString(),
            });
            writeEvent("done", { order_id: order.id, status: currentStatus });
            cleanup();
            return;
          }

          currentStatus = updated;
          writeEvent("status", {
            order_id: order.id,
            status: currentStatus,
            eta_mins: currentStatus === "DELIVERED" ? 0 : order.eta_mins,
            timestamp: new Date().toISOString(),
          });

          if (currentStatus === "DELIVERED") {
            writeEvent("done", { order_id: order.id, status: currentStatus });
            cleanup();
          } else {
            scheduleNext();
          }
        } catch (err) {
          writeEvent("error", {
            order_id: order.id,
            message: err instanceof Error ? err.message : "Failed to advance order status",
          });
          cleanup();
        }
      }, env.SSE_STEP_INTERVAL_MS);
    };

    scheduleNext();
  } catch (err) {
    next(err);
  }
});
