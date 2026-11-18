import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { connect } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const port = Number(process.env.MONGO_LOCAL_PORT || 27017);
const host = "127.0.0.1";
const runtime = resolve(".wellora");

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
if (await listening()) {
  console.log(`Reusing the local instance at ${host}:${port}.`);
} else {
  const data = join(runtime, "mongo");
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
