import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";


const API_PORT = Number(process.env.API_PORT ?? 5050);

export default defineConfig({
  plugins: [react()],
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
