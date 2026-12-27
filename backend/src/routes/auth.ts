import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import {
  createSession,
  hashPassword,
  requireAuth,
  revokeSession,
  verifyPassword,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { env } from "../config/env.js";
import { sendPasswordResetEmail } from "../services/email.js";
import { normalizeAllergens } from "../services/guardrails.js";

const DietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);

const SignupSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(80).default("Twiggy User"),
  address: z.string().trim().min(1).max(200).default("City Centre"),
  city: z.string().trim().min(1).max(60).default("Bengaluru"),
  diet: DietSchema.default("veg"),
  allergens: z.array(z.string()).default([]),
  budget: z.number().int().positive().nullable().optional(),
});

const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const ProfilePatchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  address: z.string().trim().min(1).max(200).optional(),
  city: z.string().trim().min(1).max(60).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().int().positive().nullable().optional(),
});

const ForgotRequestSchema = z.object({
  email: z.string().trim().email(),
});

const ForgotResetSchema = z.object({
  token: z.string().trim().min(16).max(128),
  newPassword: z.string().min(8).max(128),
});

async function ensureResetTable(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

const EvalTokenSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string()).default([]),
  city: z.string().trim().min(1),
  budget: z.number().int().positive(),
});

export const authRouter = Router();

authRouter.post("/auth/signup", async (req, res, next) => {
  try {
    const body = SignupSchema.parse(req.body);
    const email = body.email.toLowerCase();
    const allergens = normalizeAllergens(body.allergens);
    const passwordHash = hashPassword(body.password);

    const existing = await pool.query(`SELECT id FROM users WHERE LOWER(email) = $1`, [email]);
    if (existing.rows.length > 0) {
      res.status(409).json({ error: "EMAIL_EXISTS", message: "An account with this email already exists" });
      return;
    }

    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, name, address, city, diet, allergens, budget, is_eval_user)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,FALSE)
       RETURNING id, email, name, address, city, diet, allergens, budget, is_eval_user, created_at`,
      [email, passwordHash, body.name, body.address, body.city, body.diet, allergens, body.budget ?? null],
    );

    const user = rows[0]!;
    const token = await createSession(user.id as string, false);
    res.status(201).json({ token, user });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/auth/login", async (req, res, next) => {
  try {
    const body = LoginSchema.parse(req.body);
    const email = body.email.toLowerCase();

    const { rows } = await pool.query(
      `SELECT id, email, password_hash, name, address, city, diet, allergens, budget, is_eval_user, created_at
       FROM users
       WHERE LOWER(email) = $1`,
      [email],
    );
    const user = rows[0];
    if (!user || !verifyPassword(body.password, user.password_hash as string)) {
      res.status(401).json({ error: "INVALID_CREDENTIALS", message: "Invalid email or password" });
      return;
    }

    const token = await createSession(user.id as string, Boolean(user.is_eval_user));
    const { password_hash: _omitted, ...safeUser } = user;
    res.json({ token, user: safeUser });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/auth/logout", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.rawToken) {
      await revokeSession(req.rawToken);
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get("/auth/me", requireAuth, async (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

authRouter.patch("/auth/profile", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = ProfilePatchSchema.parse(req.body);
    const user = req.user!;

    const nextName = body.name ?? user.name;
    const nextAddress = body.address ?? user.address;
    const nextCity = body.city ?? user.city;
    const nextDiet = body.diet ?? user.diet;
    const nextAllergens =
      body.allergens !== undefined ? normalizeAllergens(body.allergens) : user.allergens;
    const nextBudget = body.budget !== undefined ? body.budget : user.budget;

    const { rows } = await pool.query(
      `UPDATE users
       SET name = $2, address = $3, city = $4, diet = $5, allergens = $6, budget = $7
       WHERE id = $1
       RETURNING id, email, name, address, city, diet, allergens, budget, is_eval_user, created_at`,
      [user.id, nextName, nextAddress, nextCity, nextDiet, nextAllergens, nextBudget],
    );

    res.json({ user: rows[0] });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/auth/forgot-password/request", async (req, res, next) => {
  try {
    const body = ForgotRequestSchema.parse(req.body);
    const email = body.email.toLowerCase();
    await ensureResetTable();

    const hasResend = Boolean(env.RESEND_API_KEY);
    if (!hasResend && env.NODE_ENV === "production") {
      res.status(503).json({
        error: "EMAIL_NOT_CONFIGURED",
        message: "Password reset email service is not configured. Set RESEND_API_KEY on the server.",
      });
      return;
    }

    const { rows } = await pool.query(`SELECT id FROM users WHERE LOWER(email) = $1`, [email]);
    const user = rows[0];
    if (!user) {
      res.json({
        ok: true,
        expires_in_seconds: 600,
        message: "If an account exists for that email, a 10-minute reset token has been sent.",
      });
      return;
    }

    const rawToken = crypto.randomBytes(16).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

    await pool.query(
      `UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`,
      [user.id],
    );
    await pool.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '10 minutes')`,
      [user.id, tokenHash],
    );

    if (hasResend) {
      await sendPasswordResetEmail(email, rawToken);
      res.json({
        ok: true,
        expires_in_seconds: 600,
        message: "If an account exists for that email, a 10-minute reset token has been sent.",
      });
      return;
    }

    res.json({
      ok: true,
      expires_in_seconds: 600,
      token: rawToken,
      message: "10-minute single-use reset token generated (local dev mode).",
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/auth/forgot-password/reset", async (req, res, next) => {
  const client = await pool.connect();
  try {
    const body = ForgotResetSchema.parse(req.body);
    const tokenHash = crypto.createHash("sha256").update(body.token.trim()).digest("hex");
    await ensureResetTable();

    await client.query("BEGIN");
    const { rows } = await client.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       RETURNING user_id`,
      [tokenHash],
    );
    const consumed = rows[0];
    if (!consumed) {
      await client.query("ROLLBACK");
      res.status(400).json({
        error: "INVALID_OR_EXPIRED_TOKEN",
        message: "Reset token is invalid, expired (10-min limit), or already used.",
      });
      return;
    }

    const nextHash = hashPassword(body.newPassword);
    await client.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [consumed.user_id, nextHash]);
    await client.query(`DELETE FROM sessions WHERE user_id = $1`, [consumed.user_id]);
    await client.query("COMMIT");

    res.json({ ok: true, message: "Password reset successfully. Please sign in with your new password." });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

authRouter.post("/auth/change-password", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = ChangePasswordSchema.parse(req.body);
    const userId = req.user!.id;
    const { rows } = await pool.query(`SELECT password_hash FROM users WHERE id = $1`, [userId]);
    const row = rows[0];
    if (!row || !verifyPassword(body.currentPassword, row.password_hash as string)) {
      res.status(401).json({ error: "INVALID_CURRENT_PASSWORD", message: "Current password is incorrect" });
      return;
    }
    const nextHash = hashPassword(body.newPassword);
    await pool.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [userId, nextHash]);
    // Keep the current session alive while invalidating other devices
    if (req.rawToken) {
      const currentHash = crypto.createHash("sha256").update(req.rawToken).digest("hex");
      await pool.query(`DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2`, [userId, currentHash]);
    }
    res.json({ ok: true, message: "Password updated successfully." });
  } catch (err) {
    next(err);
  }
});

authRouter.delete("/auth/account", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  const userId = req.user!.id;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`DELETE FROM cart_items WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM order_confirmations WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM password_reset_tokens WHERE user_id = $1`, [userId]).catch(() => {});
    await client.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM orders WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
    await client.query("COMMIT");
    res.json({ ok: true, message: "Account permanently deleted." });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

authRouter.post("/eval/token", async (req, res, next) => {
  try {
    const body = EvalTokenSchema.parse(req.body);
    const nonce = crypto.randomBytes(8).toString("hex");
    const email = `eval-${Date.now()}-${nonce}@eval.twiggy.local`;
    const passwordHash = hashPassword(crypto.randomBytes(24).toString("hex"));
    const allergens = normalizeAllergens(body.allergens);

    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, name, address, city, diet, allergens, budget, is_eval_user)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,TRUE)
       RETURNING id`,
      [email, passwordHash, `Eval User ${nonce}`, `${body.city} Central`, body.city, body.diet, allergens, body.budget],
    );

    const userId = rows[0]!.id as string;
    const token = await createSession(userId, true);
    res.status(201).json({ token });
  } catch (err) {
    next(err);
  }
});
