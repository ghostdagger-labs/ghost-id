import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig({
  plugins: [vue()],
  clearScreen: false,
  optimizeDeps: {
    // These modules load only when a create/change-password flow is reached.
    // Pre-bundle them so opening that flow in a fresh child window never makes
    // Vite invalidate the page while its first dynamic imports are in flight.
    include: ["@zxcvbn-ts/core", "@zxcvbn-ts/language-common", "@zxcvbn-ts/language-en"]
  },
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: ["es2022", "safari15"],
    sourcemap: true,
    rollupOptions: {
      input: {
        workbench: new URL("./index.html", import.meta.url).pathname,
        pairingHarness: new URL("./pairing-harness.html", import.meta.url).pathname
      }
    }
  }
});
