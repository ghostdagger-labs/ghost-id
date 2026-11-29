import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vue from "@vitejs/plugin-vue";
import { defineConfig, type Plugin } from "vite";

const websiteDirectory = dirname(fileURLToPath(import.meta.url));
const designDirectory = resolve(websiteDirectory, "../docs/design/v2");
const designPages = {
  prototype: "GhostID Prototype v2.dc.html",
  brand: "GhostID Brand.dc.html"
};
const designAssets = new Map<string, { contentType: string; sourcePath: string }>();
for (const [route, filename] of Object.entries(designPages)) {
  designAssets.set(`${route}/index.html`, {
    contentType: "text/html; charset=utf-8",
    sourcePath: filename
  });
  designAssets.set(`${route}/support.js`, {
    contentType: "text/javascript; charset=utf-8",
    sourcePath: "support.js"
  });
  for (const asset of ["ghostid-app-icon.svg", "ghostid-mark.svg", "ghostid-mark-white.svg"]) {
    designAssets.set(`${route}/assets/${asset}`, {
      contentType: "image/svg+xml",
      sourcePath: `assets/${asset}`
    });
  }
}

function designPreviewAssets(): Plugin {
  return {
    name: "ghostid-design-preview-assets",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? "/", "http://127.0.0.1");
        if (Object.keys(designPages).some((route) => url.pathname === `/${route}`)) {
          response.statusCode = 308;
          response.setHeader("Location", `${url.pathname}/${url.search}`);
          response.end();
          return;
        }
        const pathname = url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname;
        const asset = designAssets.get(pathname.slice(1));
        if (!asset) {
          next();
          return;
        }
        response.statusCode = 200;
        response.setHeader("Content-Type", asset.contentType);
        response.setHeader("Cache-Control", "no-store");
        response.end(readFileSync(resolve(designDirectory, asset.sourcePath)));
      });
    },
    generateBundle() {
      for (const [fileName, asset] of designAssets) {
        this.emitFile({
          type: "asset",
          fileName,
          source: readFileSync(resolve(designDirectory, asset.sourcePath))
        });
      }
    }
  };
}

export default defineConfig({
  base: "./",
  plugins: [vue(), designPreviewAssets()],
  clearScreen: false,
  cacheDir: "node_modules/.vite-ghostid-website",
  server: { host: "127.0.0.1", port: 1431, strictPort: true },
  build: { target: ["es2022", "safari15"], sourcemap: true }
});
