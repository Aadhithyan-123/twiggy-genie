import { Router } from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { runGenieAgentStream } from "../services/agent.js";

const ChatSchema = z.object({
  message: z.string().min(1).max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      }),
    )
    .default([]),
});

export const agentRouter = Router();

agentRouter.use(requireAuth);

// G1: Streaming replies + readable tool-call trace over SSE
agentRouter.post("/agent/chat", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = ChatSchema.parse(req.body);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    let closed = false;
    req.on("close", () => {
      closed = true;
    });

    const emit = (event: { type: string; data: Record<string, unknown> }) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event.type}\n`);
      res.write(`data: ${JSON.stringify(event.data)}\n\n`);
    };

    await runGenieAgentStream(req.user!, body.history, body.message, emit);

    if (!closed && !res.writableEnded) {
      res.end();
    }
  } catch (err) {
    if (!res.headersSent) {
      next(err);
      return;
    }
    res.write(`event: error\n`);
    res.write(
      `data: ${JSON.stringify({ message: err instanceof Error ? err.message : "Agent error" })}\n\n`,
    );
    res.end();
  }
});
