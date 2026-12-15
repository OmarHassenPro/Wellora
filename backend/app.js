import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import mongoose from "mongoose";
import { authRouter } from "./routes/auth.js";
import { config } from "./config.js";
import { HttpError } from "./utils/http.js";
import { profileRouter } from "./routes/profile.js";
import { catalogueRouter } from "./routes/catalogue.js";
import { plannerRouter } from "./routes/planner.js";
import { shoppingRouter } from "./routes/shopping.js";
import { photosRouter } from "./routes/photos.js";
import { recordsRouter } from "./routes/records.js";
import { accountRouter, adminRouter } from "./routes/admin.js";
import { aiRouter } from "./routes/ai.js";
import { billingRouter } from "./routes/billing.js";
import { recipeVariationRouter } from "./routes/recipe-variations.js";

const databaseUnavailable = (res) =>
  res.status(503).json({
    error:
      "Wellora can’t reach its database right now. Please try again shortly.",
    details: { code: "DATABASE_UNAVAILABLE" },
  });

export function createApp({ isInitialized = () => true } = {}) {
  if (!config.secret || config.secret.length < 32)
    throw new Error("Set SESSION_SECRET to at least 32 random characters.");
  const app = express();
  if (process.env.RENDER === "true") app.set("trust proxy", 1);
  const databaseReady = () =>
    mongoose.connection.readyState === 1 && isInitialized();
  app.disable("x-powered-by");
  app.use(
    helmet({
      strictTransportSecurity: config.production ? undefined : false,
      contentSecurityPolicy: {
        directives: {
          imgSrc: ["'self'", "data:", "blob:"],
          upgradeInsecureRequests: config.production ? [] : null,
        },
      },
    }),
  );
  app.use(
    "/api",
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        const localHost =
          !config.production &&
          ["127.0.0.1", "localhost", "[::1]"].includes(req.hostname);
        const sameLocalOrigin =
          localHost && req.get("origin") === `http://${req.get("host")}`;
        if (
          req.get("sec-fetch-site") === "cross-site" ||
          (req.get("origin") &&
            req.get("origin") !== config.origin &&
            !sameLocalOrigin)
        ) {
          return next(
            new HttpError(403, "This request must come from Wellora."),
          );
        }
      }
      next();
    },
    express.json({ limit: "1mb" }),
    cookieParser(),
  );
  app.get("/api/health", (_req, res) => {
    const ready = databaseReady();
    res
      .status(ready ? 200 : 503)
      .json({ status: ready ? "ready" : "database unavailable" });
  });
  app.use("/api", (_req, res, next) => {
    if (!databaseReady()) return databaseUnavailable(res);
    next();
  });
  app.use("/api/auth", authRouter);
  app.use("/api/profile", profileRouter);
  app.use("/api/catalogue", catalogueRouter);
  app.use("/api/planner", plannerRouter);
  app.use("/api/shopping", shoppingRouter);
  app.use("/api/photos", photosRouter);
  app.use("/api/records", recordsRouter);
  app.use("/api/account", accountRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/ai", aiRouter);
  app.use("/api/billing", billingRouter);
  app.use("/api/recipe-variations", recipeVariationRouter);
  app.use("/api", (_req, _res, next) =>
    next(new HttpError(404, "This API route does not exist.")),
  );
  const dist = fileURLToPath(new URL("../frontend/dist/", import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist, { redirect: false, index: false }));
    app.get(/\.(?:avif|webp|png|jpe?g|svg|css|js|woff2?)$/i, (_req, res) =>
      res.sendStatus(404),
    );
    app.get("/{*path}", (_req, res) =>
      res.sendFile(resolve(dist, "index.html")),
    );
  }
  app.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.code === 11000)
      return res
        .status(409)
        .json({ error: "This username, email or record already exists." });
    if (err instanceof HttpError)
      return res
        .status(err.status)
        .json({ error: err.message, details: err.details });
    if (
      err.name === "ValidationError" ||
      err.name === "CastError" ||
      err.type === "entity.parse.failed"
    ) {
      return res.status(400).json({ error: "Check the submitted values." });
    }
    if (err.status === 413 || err.code === "LIMIT_FILE_SIZE")
      return res.status(413).json({ error: "Use an image under 8 MB." });
    if (err.name === "MulterError")
      return res.status(400).json({ error: "Choose one supported photo." });
    if (
      err instanceof mongoose.mongo.MongoServerSelectionError ||
      err instanceof mongoose.mongo.MongoNetworkError ||
      !databaseReady()
    )
      return databaseUnavailable(res);
    console.error("Wellora request failed.", err.name, err.code || "");
    return res
      .status(500)
      .json({ error: "Wellora could not save or retrieve this request." });
  });
  return app;
}
