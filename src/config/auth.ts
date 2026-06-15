import crypto from "crypto";
import dotenv from "dotenv";

dotenv.config();

const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");

if (!process.env.SESSION_SECRET) {
  console.warn(
    "SESSION_SECRET is not set; using a random secret. Sessions will be invalidated on restart. " +
      "Set SESSION_SECRET in .env for stable sessions."
  );
}

export const authConfig = {
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  sessionSecret,
  sessionTtl: "7d" as const,
};

export const googleAuthEnabled = Boolean(authConfig.googleClientId);
