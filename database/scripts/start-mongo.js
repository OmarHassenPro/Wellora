import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { connect } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import mongoose from "mongoose";
import { config, localMongoPort as port } from "../../backend/config.js";

const host = "127.0.0.1";
const runtime = resolve(".wellora");
const data = join(runtime, "mongo");
const localUri = `mongodb://${host}:${port}`;

function listening() {
  return new Promise((done) => {
    const socket = connect(port, host);
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
    socket.setTimeout(500, () => {
      socket.destroy();
      done(false);
    });
  });
}

async function findBinary() {
  if (process.env.MONGOD_PATH) return process.env.MONGOD_PATH;
  if (process.platform === "win32" && process.env.ProgramFiles) {
    const root = join(process.env.ProgramFiles, "MongoDB", "Server");
    if (existsSync(root)) {
      const versions = (await readdir(root)).sort((a, b) =>
        b.localeCompare(a, "en", { numeric: true }),
      );
      const binaries = versions.map((version) =>
        join(root, version, "bin", "mongod.exe"),
      );
      if (binaries.some(existsSync)) return binaries.find(existsSync);
    }
  }
  return "mongod";
}

if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error("MONGO_LOCAL_PORT must be a valid local port.");
if (process.argv.includes("--if-needed") && !config.database.startsWith(`${localUri}/`)) {
  console.log("Using the MongoDB server configured in MONGODB_URI.");
  process.exit(0);
}
if (!config.database.startsWith(`${localUri}/`))
  throw new Error(
    `To use Wellora's project database, set MONGODB_URI=${localUri}/wellora in .env. To use a MongoDB instance you manage, start it and run npm run dev.`,
  );
if (await listening()) {
  const client = new mongoose.mongo.MongoClient(localUri, {
    serverSelectionTimeoutMS: 2000,
  });
  let dataPath;
  try {
    const options = await client.db("admin").command({ getCmdLineOpts: 1 });
    dataPath = options.parsed?.storage?.dbPath;
  } catch {
    throw new Error(
      `Port ${port} is occupied. Wellora could not verify the MongoDB data folder.`,
    );
  } finally {
    await client.close();
  }
  const normalized = (path) =>
    process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
  if (!dataPath || normalized(dataPath) !== normalized(data))
    throw new Error(
      `Port ${port} is occupied by another instance. Choose a free MONGO_LOCAL_PORT and update MONGODB_URI to match.`,
    );
  console.log(`Reusing Wellora's project database at ${host}:${port}.`);
} else {
  const log = join(runtime, "mongo.log");
  await mkdir(data, { recursive: true });
  const child = spawn(
    await findBinary(),
    [
      "--bind_ip",
      host,
      "--port",
      String(port),
      "--dbpath",
      data,
      "--logpath",
      log,
      "--logappend",
    ],
    { detached: true, windowsHide: true, stdio: "ignore" },
  );
  await new Promise((ready, failed) => {
    child.once("spawn", ready);
    child.once("error", () =>
      failed(
        new Error(
          "Install MongoDB Community Server or set MONGOD_PATH to mongod.",
        ),
      ),
    );
  });
  child.unref();
  for (let trial = 0; trial < 25; trial++) {
    if (await listening()) break;
    if (child.exitCode !== null)
      throw new Error(`MongoDB stopped. See ${log}.`);
    await delay(400);
  }
  if (!(await listening()))
    throw new Error(`MongoDB did not become ready. See ${log}.`);
  console.log(
    `Wellora MongoDB is listening on ${host}:${port} (PID ${child.pid}).`,
  );
}
