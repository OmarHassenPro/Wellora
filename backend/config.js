import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { openDatabase } from "../database/connection.js";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
  if (process.env.NODE_ENV !== "production") {
    // The development launcher may pass email settings from before a watch restart.
    const local = parseEnv(readFileSync(".env", "utf8"));
    for (const key of Object.keys(local)) {
      if (key.startsWith("SMTP_") || key === "RESET_FROM" || key === "RESET_URL")
        process.env[key] = local[key];
    }
  }
}

const origin =
  process.env.APP_ORIGIN ||
  process.env.RENDER_EXTERNAL_URL ||
  "http://localhost:5173";

export const config = {
  production: process.env.NODE_ENV === "production",
  database: process.env.MONGODB_URI?.trim(),
  host: process.env.HOST || "127.0.0.1",
  port: Number(process.env.PORT || 5000),
  origin,
  secret: process.env.SESSION_SECRET,
  resetUrl: process.env.RESET_URL || `${origin}/reset-password`,
};

export function requireAtlasDatabase(uri = config.database) {
  if (uri?.includes("<atlas-"))
    throw new Error(
      "Replace the Atlas username and password placeholders in MONGODB_URI.",
    );
  const match =
    /^(mongodb(?:\+srv)?):\/\/([^/?#]+)\/([^/?#]+)(?:\?([^#]*))?$/.exec(
      uri ?? "",
    );
  // Remove credentials before splitting the Atlas host list.
  const hosts =
    match?.[2].slice(match[2].lastIndexOf("@") + 1).split(",") || [];
  const options = new URLSearchParams(match?.[4]?.toLowerCase());
  // Reject connection options that weaken certificate checks or disable TLS.
  const secure =
    !options.has("tls", "false") &&
    !options.has("ssl", "false") &&
    ![
      "tlsinsecure",
      "tlsallowinvalidcertificates",
      "tlsallowinvalidhostnames",
    ].some((option) => options.has(option, "true"));
  if (
    !match ||
    !hosts.every((host) =>
      /^[a-z0-9.-]+\.mongodb\.net(?::27017)?$/i.test(host),
    ) ||
    !secure ||
    (match[1] === "mongodb" &&
      !options.has("tls", "true") &&
      !options.has("ssl", "true"))
  )
    throw new Error(
      "Set MONGODB_URI to a MongoDB Atlas connection string with a database name and TLS enabled.",
    );
  return uri;
}

export async function connectDatabase(uri = config.database, options) {
  await openDatabase(requireAtlasDatabase(uri), options);
}
