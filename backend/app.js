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

import { checkOrigin, requireDatabase, handleApiError } from "./middleware/api.js";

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
    checkOrigin,
    express.json({ limit: "1mb" }),
    cookieParser(),
  );
  app.get("/api/health", (_req, res) => {
    const ready = databaseReady();
    res
      .status(ready ? 200 : 503)
      .json({ status: ready ? "ready" : "database unavailable" });
  });
  app.use("/api", requireDatabase(databaseReady));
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
  app.use(handleApiError(databaseReady));
  return app;
}
