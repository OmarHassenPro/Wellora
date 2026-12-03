import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { requireAtlasDatabase } from "../backend/config.js";

const useEditor = process.argv.includes("--vscode");
const viteArgs = process.argv.slice(2).filter((arg) => arg !== "--vscode");
const previewUrl = "http://127.0.0.1:5173";

async function previewReady() {
  try {
    const options = { signal: AbortSignal.timeout(1200) };
    const [page, api] = await Promise.all([
      fetch(previewUrl, options),
      fetch(`${previewUrl}/api/health`, options),
    ]);
    return (
      page.ok &&
      api.ok &&
      (await page.text()).includes("<title>Wellora") &&
      (await api.json()).status === "ready"
    );
  } catch {
    return false;
  }
}

async function launch() {
  requireAtlasDatabase();
  if (useEditor) {
    console.log("Opening Wellora in VS Code…");
    if (await previewReady()) {
      console.log("Wellora is ready in VS Code.");
      return;
    }
  }

  const children = [
    spawn(process.execPath, ["--watch", "backend/index.js"], {
      stdio: "inherit",
    }),
    spawn(
      process.execPath,
      ["node_modules/vite/bin/vite.js", "frontend", ...viteArgs],
      {
        stdio: "inherit",
      },
    ),
  ];
  let closing = false;
  function close(code = 0) {
    if (closing) return;
    closing = true;
    for (const child of children) child.kill();
    process.exitCode = code;
  }
  for (const child of children) {
    child.once("error", (error) => {
      console.error(error.message);
      close(1);
    });
    child.once("exit", (code) => close(code ?? 0));
  }
  process.on("SIGINT", () => close());
  process.on("SIGTERM", () => close());

  if (useEditor) {
    const deadline = Date.now() + 60000;
    while (!closing && !(await previewReady())) {
      if (Date.now() >= deadline) {
        console.error(
          "Wellora could not reach the local website and database. Check the messages above.",
        );
        close(1);
        break;
      }
      await delay(350);
    }
    if (!closing) console.log("Wellora is ready in VS Code.");
  }
}

await launch();
