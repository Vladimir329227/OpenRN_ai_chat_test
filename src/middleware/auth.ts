import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { authConfig } from "../config/auth";

export interface AuthUser {
  email: string;
  name: string;
  picture: string;
  type: "google" | "email";
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function extractToken(req: Request): string {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : "";
}

/** Verifies the session JWT and returns the user, or null if invalid/missing. */
export function getUserFromRequest(req: Request): AuthUser | null {
  const token = extractToken(req);
  if (!token) return null;
  try {
    const payload = jwt.verify(token, authConfig.sessionSecret) as {
      email: string;
      name: string;
      picture?: string;
      type?: "google" | "email";
    };
    return {
      email: payload.email,
      name: payload.name,
      picture: payload.picture || "",
      type: payload.type === "email" ? "email" : "google",
    };
  } catch {
    return null;
  }
}

/** Express middleware: requires a valid session, otherwise 401. */
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = getUserFromRequest(req);
  if (!user) {
    return res.status(401).json({ error: "Authentication required." });
  }
  req.user = user;
  next();
}

/** Express middleware: attaches req.user if present, but never blocks. */
export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const user = getUserFromRequest(req);
  if (user) req.user = user;
  next();
}
