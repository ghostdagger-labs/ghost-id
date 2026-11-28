import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig({
  plugins: [vue()],
  clearScreen: false,
  // Keep the interactive Tauri server isolated from alternate Vite configs
  // used by browser acceptance and visual-regression runs. Sharing Vite's
  // default cache lets either server invalidate the other's lazy imports.
  cacheDir: "node_modules/.vite-ghostid-workbench",
  optimizeDeps: {
    // These modules load only when a create/change-password flow is reached.
    // Pre-bundle them so opening that flow in a fresh child window never makes
    // Vite invalidate the page while its first dynamic imports are in flight.
    // They belong to the linked core workspace, so resolve them through that
    // package instead of treating them as direct dependencies of this app.
    include: [
      "@ghostdagger/ghostid-core > @zxcvbn-ts/core",
      "@ghostdagger/ghostid-core > @zxcvbn-ts/language-common",
      "@ghostdagger/ghostid-core > @zxcvbn-ts/language-en"
    ]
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
