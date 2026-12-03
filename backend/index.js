import { createApp } from "./app.js";
import { setTimeout as delay } from "node:timers/promises";
import { config, connectDatabase, requireAtlasDatabase } from "./config.js";
import { Journal, Session, User } from "../database/models.js";

const uri = requireAtlasDatabase();
let initialized = false;
const app = createApp({ isInitialized: () => initialized });
app.listen(config.port, config.host, () =>
  console.log(`Wellora API listening on http://${config.host}:${config.port}`),
);

while (true) {
  try {
    await connectDatabase(uri);
    break;
  } catch (error) {
    if (error.name !== "MongooseServerSelectionError") throw error;
    console.warn("Could not connect to MongoDB Atlas. Retrying in 10 seconds.");
    await delay(10_000);
  }
}
await Promise.all([User.init(), Journal.init(), Session.init()]);
initialized = true;
