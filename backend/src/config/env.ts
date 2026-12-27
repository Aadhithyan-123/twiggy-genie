import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  CONFIRMATION_HMAC_SECRET: z
    .string()
    .min(32, "CONFIRMATION_HMAC_SECRET must be at least 32 characters")
    .optional(),
  JWT_EXPIRES_IN_SECONDS: z.coerce.number().int().positive().default(604800),
  RENDER_EXTERNAL_URL: z.string().optional().default(""),
  CORS_ORIGINS: z.string().default("http://localhost:5173,http://127.0.0.1:5173"),
  MCP_ALLOWED_ORIGINS: z
    .string()
    .default("http://localhost:5173,http://127.0.0.1:5173,http://localhost:3001,http://127.0.0.1:3001"),
  CONFIRMATION_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  RECONFIRM_THRESHOLD_INR: z.coerce.number().int().positive().default(2000),
  SSE_STEP_INTERVAL_MS: z.coerce.number().int().min(200).max(60000).default(5000),
  DATA_DIR: z.string().default("./data"),
  GEMINI_API_KEY: z.string().default(""),
  GEMINI_MODEL: z.string().default("gemini-3.5-flash-lite"),
  ENABLE_LIVE_WEATHER: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  OPENWEATHER_API_KEY: z.string().default(""),
  RESEND_API_KEY: z.string().default(""),
  RESEND_FROM_EMAIL: z.string().default("Twiggy Genie <onboarding@resend.dev>"),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const renderExternalOrigin = parsed.data.RENDER_EXTERNAL_URL.trim().replace(/\/+$/, "");

function parseOrigins(raw: string, extraOrigin: string): string[] {
  const list = raw
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  if (extraOrigin) {
    list.push(extraOrigin);
  }
  return Array.from(new Set(list));
}

export const env = {
  ...parsed.data,
  CONFIRMATION_HMAC_SECRET: parsed.data.CONFIRMATION_HMAC_SECRET ?? parsed.data.JWT_SECRET,
  renderExternalOrigin,
  corsOrigins: parseOrigins(parsed.data.CORS_ORIGINS, renderExternalOrigin),
  mcpAllowedOrigins: parseOrigins(parsed.data.MCP_ALLOWED_ORIGINS, renderExternalOrigin),
};
