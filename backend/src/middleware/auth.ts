import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import type { UserProfile } from "../services/commerce.js";
import type { UserDiet } from "../services/guardrails.js";

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
}

interface TokenPayload {
  sub: string;
  is_eval: boolean;
  iat: number;
  exp: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, "hex");
  const derivedBuf = crypto.scryptSync(password, salt, keyBuf.length);
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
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

export async function loadUserByToken(token: string): Promise<UserProfile | null> {
  const payload = verifyToken(token);
  if (!payload) return null;

  const { rows } = await pool.query(
    `SELECT id, email, name, address, city, diet, allergens, budget, is_eval_user
     FROM users
     WHERE id = $1`,
    [payload.sub],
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
      res.status(401).json({ error: "UNAUTHORIZED", message: "Invalid or expired token" });
      return;
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}
