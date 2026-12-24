import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dataDir = mkdtempSync(join(tmpdir(), "prooflane-browser-"));
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 30000,
  use: { baseURL: "http://127.0.0.1:4142", trace: "retain-on-failure" },
  webServer: {
    command: "node dist/server/index.js",
    url: "http://127.0.0.1:4142/api/health",
    env: {
      PROOFLANE_PORT: "4142",
      PROOFLANE_DATA_DIR: dataDir,
      PROOFLANE_TOKEN: "",
      PROOFLANE_HOST: "127.0.0.1",
    },
    reuseExistingServer: false,
  },
});
