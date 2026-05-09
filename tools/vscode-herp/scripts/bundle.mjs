/**
 * Bundles the extension into a single CommonJS file so the .vsix doesn't need
 * node_modules at runtime. The pnpm symlink layout breaks plain `node_modules`
 * inside a packaged extension, so bundling is the reliable path.
 */
import * as esbuild from "esbuild";

await esbuild.build({
    entryPoints: ["src/extension.ts"],
    bundle: true,
    outfile: "out/extension.js",
    platform: "node",
    target: "node18",
    format: "cjs",
    external: ["vscode"],
    sourcemap: true,
    minify: false,
    loader: {
        ".json": "json",
    },
    logLevel: "info",
});
