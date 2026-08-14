import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";


const API_PORT = Number(process.env.API_PORT ?? 5050);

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
  plugins: [react(), stripDevToolsInBuild],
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
  },
});
