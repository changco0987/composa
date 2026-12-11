import { defineConfig } from "@playwright/test";

// Expects the API on http://localhost:5180 (start it separately); only Vite is started here.
// E2E_PREVIEW=1 runs against the production build (`pnpm build` first) with the production security headers.
const preview = !!process.env.E2E_PREVIEW;
const url = preview ? "http://localhost:5176" : "http://localhost:5175";

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: url, trace: "retain-on-failure" },
  webServer: { command: preview ? "pnpm exec vite preview" : "pnpm dev", url, reuseExistingServer: !process.env.CI },
});
