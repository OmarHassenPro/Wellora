import { createApp } from "./app.js";
import { setTimeout as delay } from "node:timers/promises";
import { config, connectDatabase, requireAtlasDatabase } from "./config.js";
import { Journal, Session, User } from "../database/models.js";

// Reject invalid configuration before starting a server that could never become ready.
const uri = requireAtlasDatabase();
let initialized = false;
// Pass a function so the health check sees the updated flag after initialization.
const app = createApp({ isInitialized: () => initialized });
app.listen(config.port, config.host, () =>
  console.log(`Wellora API listening on http://${config.host}:${config.port}`),
);

// Retry temporary Atlas connection failures while the API reports its status.
while (true) {
  try {
    await connectDatabase(uri);
    break;
  } catch (error) {
    // Retry temporary server selection failures but surface other startup errors immediately.
    if (error.name !== "MongooseServerSelectionError") throw error;
    console.warn("Could not connect to MongoDB Atlas. Retrying in 10 seconds.");
    await delay(10_000);
  }
}
// Wait for model initialization before marking the app ready.
await Promise.all([User.init(), Journal.init(), Session.init()]);
initialized = true;
