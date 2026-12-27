import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ZodError } from "zod";
import { env } from "./config/env.js";
import { pool } from "./db/pool.js";
import { handleMcpRequest } from "./mcp/server.js";
import { agentRouter } from "./routes/agent.js";
import { authRouter } from "./routes/auth.js";
import { chatRouter } from "./routes/chat.js";
import { commerceRouter } from "./routes/commerce.js";
import { contextRouter } from "./routes/context.js";
import { groupsRouter } from "./routes/groups.js";
import { ordersRouter } from "./routes/orders.js";
import { DomainError } from "./services/commerce.js";

const app = express();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDistDir = path.resolve(__dirname, "../../frontend/dist");
const frontendIndexHtml = path.join(frontendDistDir, "index.html");

const LOCAL_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) {
        cb(null, true);
        return;
      }
      const normalized = origin.replace(/\/+$/, "");
      if (env.corsOrigins.includes(normalized)) {
        cb(null, true);
        return;
      }
      if (env.NODE_ENV !== "production" && LOCAL_ORIGIN_RE.test(normalized)) {
        cb(null, true);
        return;
      }
      cb(new DomainError(403, "FORBIDDEN_ORIGIN", `Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: "1mb" }));

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, service: "twiggy-genie-backend", mcp: "/mcp" });
  } catch {
    res.status(503).json({ ok: false, error: "DB_UNAVAILABLE" });
  }
});

app.post("/mcp", handleMcpRequest);
app.get("/mcp", (_req, res) => {
  res.status(405).json({ error: "METHOD_NOT_ALLOWED", message: "Stateless Streamable HTTP MCP accepts POST" });
});
app.delete("/mcp", (_req, res) => {
  res.status(405).json({ error: "METHOD_NOT_ALLOWED", message: "Stateless MCP does not maintain sessions" });
});

app.use("/api", authRouter);
app.use("/api", commerceRouter);
app.use("/api", ordersRouter);
app.use("/api", chatRouter);
app.use("/api", agentRouter);
app.use("/api", groupsRouter);
app.use("/api", contextRouter);

if (fs.existsSync(frontendDistDir) && fs.existsSync(frontendIndexHtml)) {
  app.use(express.static(frontendDistDir));
  app.get("*", (req, res, next) => {
    if (
      req.path === "/api" ||
      req.path.startsWith("/api/") ||
      req.path === "/mcp" ||
      req.path.startsWith("/mcp/") ||
      req.path === "/health" ||
      req.path.startsWith("/health/")
    ) {
      next();
      return;
    }
    res.sendFile(frontendIndexHtml);
  });
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof DomainError) {
    res.status(err.statusCode).json({
      error: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: "VALIDATION_ERROR",
      message: "Invalid request payload",
      details: err.flatten().fieldErrors,
    });
    return;
  }
  console.error("Unhandled error:", err);
  res.status(500).json({
    error: "INTERNAL_SERVER_ERROR",
    message: "An unexpected error occurred",
  });
});

const server = app.listen(env.PORT, () => {
  console.log(`Twiggy Genie API + MCP listening on http://localhost:${env.PORT}`);
});

function shutdown() {
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
