import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vue from "@vitejs/plugin-vue";
import { defineConfig, type Plugin } from "vite";

const websiteDirectory = dirname(fileURLToPath(import.meta.url));
const prototypeDirectory = resolve(websiteDirectory, "../docs/design/v1/UI");
const prototypeFiles = {
  "/prototype/": {
    contentType: "text/html; charset=utf-8",
    source: () => readFileSync(resolve(prototypeDirectory, "GhostID Prototype.dc.html"))
  },
  "/prototype/support.js": {
    contentType: "text/javascript; charset=utf-8",
    source: () => readFileSync(resolve(prototypeDirectory, "support.js"))
  }
} as const;

function prototypeAssets(): Plugin {
  return {
    name: "ghostid-prototype-assets",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
        if (pathname === "/prototype") {
          response.statusCode = 308;
          response.setHeader("Location", "/prototype/");
          response.end();
          return;
        }

        const asset = prototypeFiles[pathname as keyof typeof prototypeFiles];
        if (!asset) {
          next();
          return;
        }

        response.statusCode = 200;
        response.setHeader("Content-Type", asset.contentType);
        response.setHeader("Cache-Control", "no-store");
        response.end(asset.source());
      });
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "prototype/index.html",
        source: prototypeFiles["/prototype/"].source()
      });
      this.emitFile({
        type: "asset",
        fileName: "prototype/support.js",
        source: prototypeFiles["/prototype/support.js"].source()
      });
    }
  };
}

export default defineConfig({
  base: "./",
  plugins: [vue(), prototypeAssets()],
  clearScreen: false,
  cacheDir: "node_modules/.vite-ghostid-website",
  server: {
    host: "127.0.0.1",
    port: 1431,
    strictPort: true
  },
  build: {
    target: ["es2022", "safari15"],
    sourcemap: true
  }
});
