import { defineConfig } from "@playwright/test";
export default defineConfig({
  testMatch: "**/tests/*.e2e.ts",
  workers: 1,
  use: {
    baseURL: process.env.E2E_URL || "http://localhost:5174",
    channel: process.env.PW_CHANNEL,
    trace: "retain-on-failure",
  },
});
