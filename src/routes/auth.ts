import { Router } from "express";
import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import { authConfig, googleAuthEnabled } from "../config/auth";
import { requireAuth } from "../middleware/auth";

export const authRouter = Router();

const googleClient = new OAuth2Client(authConfig.googleClientId);

export interface SessionUser {
  name: string;
  email: string;
  picture: string;
  type: "google" | "email";
  verified: boolean;
}

function signSession(user: SessionUser, sub: string): string {
  return jwt.sign(
    { sub, email: user.email, name: user.name, picture: user.picture, type: user.type },
    authConfig.sessionSecret,
    { expiresIn: authConfig.sessionTtl } as jwt.SignOptions
  );
}

/** Public client config consumed by the frontend (Client ID is not secret). */
authRouter.get("/config", (_req, res) => {
  res.json({
    googleClientId: authConfig.googleClientId,
    googleAuthEnabled,
  });
});

/**
 * Verifies a Google ID token (the GIS "credential") server-side: checks Google's
 * signature, the audience (our Client ID), issuer, and expiry. On success, issues
 * a signed session token the client can present on later requests.
 */
authRouter.post("/auth/google", async (req, res) => {
  if (!googleAuthEnabled) {
    return res.status(503).json({ error: "Google sign-in is not configured on the server." });
  }

  const { credential } = req.body ?? {};
  if (typeof credential !== "string" || !credential) {
    return res.status(400).json({ error: "Missing 'credential'." });
  }

  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: authConfig.googleClientId,
    });
    const payload = ticket.getPayload();

    if (!payload || !payload.email || !payload.email_verified) {
      return res.status(401).json({ error: "Google account email is not verified." });
    }

    const user: SessionUser = {
      name: payload.name || payload.email,
      email: payload.email,
      picture: payload.picture || "",
      type: "google",
      verified: true,
    };

    const token = signSession(user, payload.sub || user.email);
    return res.json({ user, token });
  } catch (err) {
    console.error("Google credential verification failed:", err);
    return res.status(401).json({ error: "Invalid Google credential." });
  }
});

/**
 * Email sign-in for the demo (no password). Issues a session token so the user
 * can use authenticated features (file upload, personal catalog). The email is
 * not verified, so type is "email" (treated as a soft identity).
 */
authRouter.post("/auth/email", (req, res) => {
  const { email } = req.body ?? {};
  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "A valid email is required." });
  }

  const user: SessionUser = {
    name: email.split("@")[0],
    email,
    picture: "",
    type: "email",
    verified: false,
  };

  const token = signSession(user, email);
  return res.json({ user, token });
});

/** Validates a session token and returns the user it belongs to. */
authRouter.get("/auth/me", requireAuth, (req, res) => {
  return res.json({ user: req.user });
});
