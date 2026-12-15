import mongoose from "mongoose";
import { config } from "../config.js";
import { HttpError } from "../utils/http.js";

const databaseUnavailable = (res) =>
  res.status(503).json({
    error:
      "Wellora can’t reach its database right now. Please try again shortly.",
    details: { code: "DATABASE_UNAVAILABLE" },
  });

export function checkOrigin(req, res, next) {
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
      return next(new HttpError(403, "This request must come from Wellora."));
    }
  }
  next();
}

export function requireDatabase(ready) {
  return (_req, res, next) => {
    if (!ready()) return databaseUnavailable(res);
    next();
  };
}

export function handleApiError(databaseReady) {
  return (err, _req, res, next) => {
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
    if (err.type === "entity.too.large")
      return res
        .status(413)
        .json({ error: "The request exceeds the 1 MB limit." });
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
  };
}
