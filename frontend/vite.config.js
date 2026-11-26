import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const envDir = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig(({ mode }) => {
  const { PORT } = loadEnv(mode, envDir, "");
  const proxy = { "/api": { target: `http://127.0.0.1:${PORT || 5000}` } };
  return {
    envDir,
    plugins: [react()],
    server: { host: "127.0.0.1", strictPort: true, proxy },
    preview: { proxy },
  };
});
