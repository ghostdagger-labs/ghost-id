import { defineConfig, devices } from "@playwright/test";

const localChromiumExecutable = process.env.GHOSTID_CHROMIUM_EXECUTABLE;
const localFirefoxExecutable = process.env.GHOSTID_FIREFOX_EXECUTABLE;

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://127.0.0.1:1420",
    locale: "en-US",
    timezoneId: "UTC",
    trace: "on-first-retry"
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(localChromiumExecutable
          ? { launchOptions: { executablePath: localChromiumExecutable } }
          : {})
      }
    },
    {
      name: "firefox",
      use: {
        ...devices["Desktop Firefox"],
        ...(localFirefoxExecutable
          ? { launchOptions: { executablePath: localFirefoxExecutable } }
          : {})
      }
    },
    { name: "webkit", use: { ...devices["Desktop Safari"] } }
  ],
  webServer: {
    command: "bun run --filter '@ghostdagger/ghostid-example-tauri-vue' dev --host 127.0.0.1",
    url: "http://127.0.0.1:1420",
    reuseExistingServer: !process.env.CI
  }
});
