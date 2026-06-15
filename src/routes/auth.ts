import { Router } from "express";
import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import { authConfig, googleAuthEnabled } from "../config/auth";

export const authRouter = Router();

const googleClient = new OAuth2Client(authConfig.googleClientId);

export interface SessionUser {
  name: string;
  email: string;
  picture: string;
  type: "google";
  verified: true;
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

    const token = jwt.sign(
      { sub: payload.sub, email: user.email, name: user.name, picture: user.picture },
      authConfig.sessionSecret,
      { expiresIn: authConfig.sessionTtl } as jwt.SignOptions
    );

    return res.json({ user, token });
  } catch (err) {
    console.error("Google credential verification failed:", err);
    return res.status(401).json({ error: "Invalid Google credential." });
  }
});

/** Validates a session token and returns the user it belongs to. */
authRouter.get("/auth/me", (req, res) => {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return res.status(401).json({ error: "No session token." });

  try {
    const payload = jwt.verify(token, authConfig.sessionSecret) as {
      email: string;
      name: string;
      picture: string;
    };
    const user: SessionUser = {
      name: payload.name,
      email: payload.email,
      picture: payload.picture || "",
      type: "google",
      verified: true,
    };
    return res.json({ user });
  } catch {
    return res.status(401).json({ error: "Invalid or expired session." });
  }
});
