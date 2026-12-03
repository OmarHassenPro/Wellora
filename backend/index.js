import { createApp } from "./app.js";
import { config, connectDatabase, requireAtlasDatabase } from "./config.js";
import { Journal, Session, User } from "../database/models.js";

const app = createApp();
await connectDatabase(requireAtlasDatabase());
await Promise.all([User.init(), Journal.init(), Session.init()]);
app.listen(config.port, config.host, () =>
  console.log(`Wellora API listening on http://${config.host}:${config.port}`),
);
