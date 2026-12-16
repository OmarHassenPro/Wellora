import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { requireAtlasDatabase } from "../backend/config.js";

const useEditor = process.argv.includes("--vscode");
// Consume the editor flag here and pass options like --open to Vite.
const viteArgs = process.argv.slice(2).filter((arg) => arg !== "--vscode");
const previewUrl = "http://127.0.0.1:5173";

async function previewStatus() {
  try {
    // Bound each probe so an unresponsive server cannot stall startup.
    const options = { signal: AbortSignal.timeout(1200) };
    // Test the UI and the proxied API together.
    const [page, api] = await Promise.all([
      fetch(previewUrl, options),
      fetch(`${previewUrl}/api/health`, options),
    ]);
    // Another app could already be listening on this port.
    if (!page.ok || !(await page.text()).includes("<title>Wellora"))
      return null;
    const { status } = await api.json();
    if (api.ok && status === "ready") return "ready";
    // Distinguish a running API waiting for Atlas from a missing server.
    if (api.status === 503 && status === "database unavailable")
      return "reconnecting";
  } catch {
    return null;
  }
  return null;
}

function reportPreview(status) {
  console.log("Wellora is ready in VS Code.");
  if (status === "reconnecting")
    console.log("MongoDB Atlas is still reconnecting.");
}

async function launch() {
  // Check Atlas configuration before starting either process.
  requireAtlasDatabase();
  if (useEditor) {
    console.log("Opening Wellora in VS Code…");
    const status = await previewStatus();
    // Reuse an existing Wellora preview when launched from VS Code.
    if (status) {
      reportPreview(status);
      return;
    }
  }

  const children = [
    // Node watches backend imports and restarts Express on changes.
    spawn(process.execPath, ["--watch", "backend/index.js"], {
      stdio: "inherit",
    }),
    spawn(
      process.execPath,
      // Launch the project's Vite build with frontend as its root.
      ["node_modules/vite/bin/vite.js", "frontend", ...viteArgs],
      {
        stdio: "inherit",
      },
    ),
  ];
  let closing = false;
  function close(code = 0) {
    // Both child exits and Ctrl+C can trigger the same shutdown.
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
    while (!closing) {
      const status = await previewStatus();
      if (status) {
        reportPreview(status);
        break;
      }
      if (Date.now() >= deadline) {
        console.error(
          "Wellora could not open the local preview. Check the messages above.",
        );
        close(1);
        break;
      }
      await delay(350);
    }
  }
}

await launch();
