import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({ mode }) => {
  const { PORT } = loadEnv(mode, process.cwd(), "");
  const proxy = { "/api": { target: `http://127.0.0.1:${PORT || 5000}` } };
  return {
    plugins: [react()],
    server: { host: "127.0.0.1", strictPort: true, proxy },
    preview: { proxy },
  };
});
