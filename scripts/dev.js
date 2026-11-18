import { spawn } from "node:child_process";

const children = [
  spawn(process.execPath, ["--watch", "server/index.js"], { stdio: "inherit" }),
  spawn(
    process.execPath,
    ["node_modules/vite/bin/vite.js", ...process.argv.slice(2)],
    { stdio: "inherit" },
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
