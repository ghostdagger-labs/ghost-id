import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: "happy-dom",
    exclude: ["tests/e2e/**", "node_modules/**"],
    restoreMocks: true
  }
});
