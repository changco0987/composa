import { defineConfig } from "@playwright/test";

// Expects the API on http://localhost:5180 (start it separately); only Vite is started here.
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  use: { baseURL: "http://localhost:5175", trace: "retain-on-failure" },
  webServer: { command: "pnpm dev", url: "http://localhost:5175", reuseExistingServer: true },
});
