import { fileURLToPath } from "url";
import * as Path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * @file Vite config of herp-ui. `vite` (dev) serves the component gallery from `gallery/` — no herp
 * API needed; `vite build` builds the library into `lib/` (ES modules plus one `herp-ui.css`).
 * Declarations come from `tsc -p tsconfig.build.json`, tokens.css from `scripts/build-tokens.ts`.
 */

const ROOT = Path.dirname(fileURLToPath(import.meta.url));

/** Readable, stable class names (`herp-control-x1y2z`), so DevTools show which part is which. */
const CSS_MODULE_NAMES = "herp-[local]-[hash:base64:5]";

/** Port of the gallery dev server (`pnpm --filter herp-ui dev` → http://127.0.0.1:3110). */
const GALLERY_PORT = 3110;

export default defineConfig(({ command }) => {
    if (command === "serve") {
        return {
            root: Path.resolve(ROOT, "gallery"),
            // The Material Icons font of the web app (`/static` there), served at `/` here.
            publicDir: Path.resolve(ROOT, "../../apps/web/static"),
            plugins: [react()],
            css: { modules: { generateScopedName: CSS_MODULE_NAMES } },
            // Not 3100: the local Gotenberg container publishes that one. strictPort makes a taken
            // port an error instead of a silent move to the next free one.
            server: { host: "127.0.0.1", port: GALLERY_PORT, strictPort: true },
        };
    }
    return {
        plugins: [react()],
        css: { modules: { generateScopedName: CSS_MODULE_NAMES } },
        build: {
            outDir: "lib",
            emptyOutDir: true,
            sourcemap: true,
            lib: {
                entry: {
                    index: Path.resolve(ROOT, "src/index.ts"),
                    tokens: Path.resolve(ROOT, "src/tokens/tokens.ts"),
                },
                formats: ["es"],
                cssFileName: "herp-ui",
            },
            rollupOptions: {
                // Peers and the behaviour libraries stay imports: the host provides one React, and
                // apps resolve Base UI / React Aria from their own install.
                external: [/^react($|\/)/, /^react-dom($|\/)/, /^@base-ui\/react($|\/)/, /^react-aria-components($|\/)/],
            },
        },
    };
});
