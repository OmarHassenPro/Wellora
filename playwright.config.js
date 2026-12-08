import { defineConfig } from "@playwright/test";

const channel =
  process.env.WELLORA_BROWSER_CHANNEL ??
  (process.platform === "win32" ? "msedge" : "");

export default defineConfig({
  testDir: "./tests/browser",
  timeout: 60000,
  expect: { timeout: 15000 },
  workers: 1,
  use: {
    baseURL: process.env.WELLORA_TEST_URL || "http://127.0.0.1:5173",
    channel: channel || undefined,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
});
