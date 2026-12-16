import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";

// nginx.conf is the single source of the production security headers; `vite preview` serves the same ones,
// so the e2e run against the production build catches CSP breakage before it ships.
const securityHeaders = Object.fromEntries(
  [...readFileSync(new URL("./nginx.conf", import.meta.url), "utf8").matchAll(/^\s*add_header\s+(\S+)\s+"([^"]+)"\s+always;/gm)].map((m) => [m[1], m[2]]),
);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5175, strictPort: true, proxy: { "/api": "http://localhost:5180", "/mcp": "http://localhost:5180" } },
  preview: { port: 5176, strictPort: true, proxy: { "/api": "http://localhost:5180", "/mcp": "http://localhost:5180" }, headers: securityHeaders },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
  },
});
