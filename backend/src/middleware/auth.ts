import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import type { UserProfile } from "../services/commerce.js";
import type { UserDiet } from "../services/guardrails.js";

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  rawToken?: string;
}

interface TokenPayload {
  sub: string;
  is_eval: boolean;
  iat: number;
  exp: number;
}

/**
 * Strong per-user salted scrypt password hash: "scrypt:<saltHex>:<derivedHex>"
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

/**
 * Verifies both "scrypt:<salt>:<hex>" and legacy "<salt>:<hex>" hashes using timingSafeEqual.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  const salt = parts.length === 3 && parts[0] === "scrypt" ? parts[1] : parts[0];
  const keyHex = parts.length === 3 && parts[0] === "scrypt" ? parts[2] : parts[1];
  if (!salt || !keyHex || parts.length < 2 || parts.length > 3) return false;

  const keyBuf = Buffer.from(keyHex, "hex");
  if (keyBuf.length === 0) return false;
  const derivedBuf = crypto.scryptSync(password, salt, keyBuf.length);
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function hashToken(token: string): string {
  return crypto.createHmac("sha256", env.JWT_SECRET).update(token, "utf8").digest("hex");
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

export function signToken(userId: string, isEvalUser: boolean): string {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: TokenPayload = {
    sub: userId,
    is_eval: isEvalUser,
    iat: nowSec,
    exp: nowSec + env.JWT_EXPIRES_IN_SECONDS,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac("sha256", env.JWT_SECRET)
    .update(`${header}.${encodedPayload}`)
    .digest("base64url");
  return `${header}.${encodedPayload}.${signature}`;
}

export function verifyToken(token: string): TokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, encodedPayload, signature] = parts as [string, string, string];

  const expectedSig = crypto
    .createHmac("sha256", env.JWT_SECRET)
    .update(`${header}.${encodedPayload}`)
    .digest();
  const actualSig = Buffer.from(signature, "base64url");
  if (expectedSig.length !== actualSig.length) return null;
  if (!crypto.timingSafeEqual(expectedSig, actualSig)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as TokenPayload;
    if (!payload.sub || typeof payload.exp !== "number") return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function createSession(userId: string, isEvalUser: boolean): Promise<string> {
  const token = signToken(userId, isEvalUser);
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + env.JWT_EXPIRES_IN_SECONDS * 1000);

  await pool.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [userId, tokenHash, expiresAt],
  );
  return token;
}

export async function revokeSession(token: string): Promise<void> {
  const tokenHash = hashToken(token);
  await pool.query(
    `UPDATE sessions SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
    [tokenHash],
  );
}

export async function loadUserByToken(token: string): Promise<UserProfile | null> {
  const payload = verifyToken(token);
  if (!payload) return null;

  const tokenHash = hashToken(token);
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.name, u.address, u.city, u.diet, u.allergens, u.budget, u.is_eval_user
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.user_id = $2
       AND s.revoked_at IS NULL
       AND s.expires_at > NOW()`,
    [tokenHash, payload.sub],
  );
  const row = rows[0];
  if (!row) return null;

  return {
    id: row.id as string,
    email: row.email as string,
    name: row.name as string,
    address: row.address as string,
    city: row.city as string,
    diet: row.diet as UserDiet,
    allergens: (row.allergens as string[]) ?? [],
    budget: row.budget !== null ? Number(row.budget) : null,
    is_eval_user: Boolean(row.is_eval_user),
  };
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.headers.authorization ?? "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const token = match?.[1]?.trim();

    if (!token) {
      res.status(401).json({ error: "UNAUTHORIZED", message: "Missing Bearer token" });
      return;
    }

    const user = await loadUserByToken(token);
    if (!user) {
      res.status(401).json({ error: "UNAUTHORIZED", message: "Invalid, revoked, or expired token" });
      return;
    }

    req.user = user;
    req.rawToken = token;
    next();
  } catch (err) {
    next(err);
  }
}
