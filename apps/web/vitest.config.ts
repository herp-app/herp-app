import { defineConfig, type Plugin } from "vitest/config";
import { defaultClientConditions, defaultServerConditions } from "vite";
import react from "@vitejs/plugin-react";

/**
 * @file Vitest config of the web app (jsdom, globals). It replaces vite.config.ts for tests, so
 * it repeats the "herp-source" resolve condition and the React dedupe: herp-ui and herp-times
 * resolve to their source here as well, with the app's one React.
 */

export default defineConfig({
  // @vitejs/plugin-react is typed against the root's vite, Vitest against its own vite copy (another
  // @types/node peer); both are vite 7.3.1, so only the type identity differs.
  plugins: react() as Plugin[],
  // Same as vite.config.ts: herp-ui and herp-times from source. herp-ui ships no built lib/ inside
  // the workspace, and herp-times needs no build for the web.
  // jsdom specs resolve like the client; `ssr` covers a spec that opts into the node environment.
  resolve: {
    conditions: ["herp-source", ...defaultClientConditions],
    dedupe: ["react", "react-dom"],
  },
  ssr: {
    resolve: {
      conditions: ["herp-source", ...defaultServerConditions],
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
  },
});
