import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { build } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "dist-preview");

await build({
  root,
  base: "./",
  configFile: false,
  plugins: [react()],
  logLevel: "warn",
  build: {
    outDir,
    emptyOutDir: true,
    // Inline the bundled fonts so the single-file preview needs no network.
    assetsInlineLimit: 1_000_000,
    rollupOptions: { input: join(root, "preview.html") },
  },
});

let html = readFileSync(join(outDir, "preview.html"), "utf8");
const scriptTag = html.match(/<script[^>]*type="module"[^>]*src="[^"]+"[^>]*><\/script>/)?.[0];
const styleTag = html.match(/<link[^>]*rel="stylesheet"[^>]*href="\.\/[^"]+"[^>]*>/)?.[0];
const scriptSrc = scriptTag?.match(/src="([^"]+)"/)?.[1];
const styleHref = styleTag?.match(/href="([^"]+)"/)?.[1];
if (!scriptTag || !styleTag || !scriptSrc || !styleHref) {
  throw new Error("Preview build did not produce the expected script and style tags.");
}

const assetPath = (ref) => join(outDir, ref.replace(/^\.\//, ""));
const js = readFileSync(assetPath(scriptSrc), "utf8").replace(/<\/script/gi, "<\\/script");
const css = readFileSync(assetPath(styleHref), "utf8");

html = html.replace(styleTag, () => `<style>\n${css}\n</style>`);
html = html.replace(scriptTag, () => `<script type="module">\n${js}\n</script>`);
html = html.replace(/<link[^>]*rel="modulepreload"[^>]*>\s*/g, "");

const target = resolve(root, "..", "site", "dashboard.html");
writeFileSync(target, html);
rmSync(outDir, { recursive: true, force: true });
process.stdout.write(`Wrote site/dashboard.html (${(html.length / 1024).toFixed(0)} KB)\n`);
