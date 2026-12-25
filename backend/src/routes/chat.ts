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

function formatAgentError(err: unknown): string {
  const raw = err instanceof Error ? err.message : "Agent error";
  try {
    const start = raw.indexOf("{");
    if (start !== -1) {
      const outer = JSON.parse(raw.slice(start)) as { error?: { message?: string; code?: number } };
      const innerMsg = outer?.error?.message;
      if (typeof innerMsg === "string") {
        try {
          const inner = JSON.parse(innerMsg) as { error?: { message?: string } };
          if (inner?.error?.message) return inner.error.message;
        } catch {
          return innerMsg;
        }
      }
    }
  } catch {
    // Fallback to raw message
  }
  return raw;
}

export const chatRouter = Router();

chatRouter.use(requireAuth);

// Phase 5 SSE streaming chat route (/api/chat) wired to the exact same 8 MCP tools
chatRouter.post("/chat", async (req: AuthenticatedRequest, res, next) => {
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
    res.write(`data: ${JSON.stringify({ message: formatAgentError(err) })}\n\n`);
    res.end();
  }
});
