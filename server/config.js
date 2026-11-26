import { existsSync } from "node:fs";
import { resolve } from "node:path";
import mongoose from "mongoose";

if (existsSync(".env")) process.loadEnvFile(".env");

export const localMongoPort = Number(process.env.MONGO_LOCAL_PORT || 27018);
const defaultMongoPort = process.platform === "win32" ? localMongoPort : 27017;

export const config = {
  production: process.env.NODE_ENV === "production",
  database:
    process.env.MONGODB_URI ||
    `mongodb://127.0.0.1:${defaultMongoPort}/wellora`,
  host: process.env.HOST || "127.0.0.1",
  port: Number(process.env.PORT || 5000),
  origin: process.env.APP_ORIGIN || "http://localhost:5173",
  secret: process.env.SESSION_SECRET,
  resetUrl: process.env.RESET_URL || "http://localhost:5173/reset-password",
  uploadDir: resolve(process.env.UPLOAD_DIR || ".wellora/uploads"),
};

export async function connectDatabase(uri = config.database) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
}
