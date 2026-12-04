import { fileURLToPath } from "url";
import * as Path from "path";
import { defaultClientConditions, defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { herpSharedPlugin } from "./vite/herpShared";

/**
 * @file Vite config of the web app: the desktop page and the mobile entry (`mobile.html`) as two
 * build inputs, the shared-module import map for app widgets, herp-ui and herp-times resolved
 * from their source, and the dev server behind the api's UI proxy.
 */

const ROOT = Path.dirname(fileURLToPath(import.meta.url));

// The index.html carries a standalone React DevTools script (http://localhost:8097) for local
// development. It must never ship in a production build, where it would resolve to the visitor's
// own machine and just fail. Strip it at build time only; `serve` (dev) keeps it.
const stripDevToolsInBuild = {
  name: "strip-devtools-in-build",
  apply: "build" as const,
  transformIndexHtml(html: string) {
    return html.replace(/\s*<script src="http:\/\/localhost:8097"><\/script>/, "");
  },
};

export default defineConfig({
  plugins: [react(), stripDevToolsInBuild, herpSharedPlugin({ root: ROOT })],
  resolve: {
    // herp-ui and herp-times are consumed from their source (the "herp-source" export condition,
    // see their package.json): edits hot-reload in the app without a package rebuild loop.
    // vitest.config.ts resolves them the same way.
    conditions: ["herp-source", ...defaultClientConditions],
    // Its source would import React from packages/herp-ui/node_modules; one copy from here, so
    // differing React versions can never load two Reacts (and break every herp-ui hook).
    dedupe: ["react", "react-dom"],
  },
  optimizeDeps: {
    include: ['use-context-selector'],
  },
  server: {
    host: "127.0.0.1",
    port: 3000,
    hmr: {
      path: "/__hmr",
      protocol: "ws",
      host: "localhost",
      clientPort: 5050,
    },
  },
    build: {
    outDir: 'build',
    rollupOptions: {
      // Second page: the mobile entry the phone shell shows in its WebView. Merged with the
      // `main` page and the shared-module entries from herpSharedPlugin, whose import map goes
      // into both pages.
      input: {
        mobile: Path.resolve(ROOT, "mobile.html"),
      },
    },
  },
});
