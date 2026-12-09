import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3005",
    viewport: { width: 1920, height: 1080 },
    channel: "chrome",
    launchOptions: {
      args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-webgl",
        "--ignore-gpu-blocklist",
      ],
    },
    trace: "off",
  },
  webServer: {
    command: "npm run start -- -p 3005 -H 127.0.0.1",
    url: "http://127.0.0.1:3005",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
