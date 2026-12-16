import mongoose from "mongoose";
import { config } from "../config.js";
import { HttpError } from "../utils/http.js";

// Give unavailable storage the same response during startup and connection loss.
const databaseUnavailable = (res) =>
  res.status(503).json({
    error:
      "Wellora can’t reach its database right now. Please try again shortly.",
    details: { code: "DATABASE_UNAVAILABLE" },
  });

// This guard runs before individual routers decide who can access a record.
export function checkOrigin(req, res, next) {
  // Keep private API replies out of browser caches.
  res.set("Cache-Control", "no-store");
  // Apply origin checks to requests that can change data.
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    // Allow matching loopback origins only during development.
    const localHost =
      !config.production &&
      ["127.0.0.1", "localhost", "[::1]"].includes(req.hostname);
    // Match the port too, even on loopback.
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

// Call the readiness function on each request so a reconnect can restore access.
export function requireDatabase(ready) {
  return (_req, res, next) => {
    // Return a temporary service error while the database is unavailable.
    if (!ready()) return databaseUnavailable(res);
    next();
  };
}

// Express identifies the returned function as error middleware by its four arguments.
export function handleApiError(databaseReady) {
  return (err, _req, res, next) => {
    // Delegate to Express once headers have already been sent.
    if (res.headersSent) return next(err);
    // Translate MongoDB duplicate keys into a conflict response.
    if (err.code === 11000)
      return res
        .status(409)
        .json({ error: "This username, email or record already exists." });
    // Preserve the public status and details set by the route.
    if (err instanceof HttpError)
      return res
        .status(err.status)
        .json({ error: err.message, details: err.details });
    // Treat malformed JSON and invalid model fields as input errors.
    if (
      err.name === "ValidationError" ||
      err.name === "CastError" ||
      err.type === "entity.parse.failed"
    ) {
      return res.status(400).json({ error: "Check the submitted values." });
    }
    // Oversized payloads need a different response from malformed values.
    if (err.type === "entity.too.large")
      return res
        .status(413)
        .json({ error: "The request exceeds the 1 MB limit." });
    // Report the same upload limit for Express and Multer errors.
    if (err.status === 413 || err.code === "LIMIT_FILE_SIZE")
      return res.status(413).json({ error: "Use an image under 8 MB." });
    if (err.name === "MulterError")
      return res.status(400).json({ error: "Choose one supported photo." });
    // Report database outages separately from unexpected server errors.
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
