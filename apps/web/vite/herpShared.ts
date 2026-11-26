import * as Path from "path";
import type { Plugin } from "vite";
import { HERP_SHARED_MODULES, HERP_SHARED_URL_PREFIX, sharedImportMap, type SharedModule } from "herp-widget/shared";

/**
 * @file Vite plugin of the web app that publishes the host's shared modules for app widgets: the
 * `/herp-shared/<file>.js` entries in the build, the import map in both pages, the dev url rewrite
 * and the dev pre-bundling of shared deps.
 */

/** A shared module's virtual id (`\0` marks it as plugin-owned, as Vite and rollup expect). */
const VIRTUAL_PREFIX = "\0herp-shared:";
/** The same id as an import specifier, for rollup inputs. */
const INPUT_PREFIX = "virtual:herp-shared:";
/** The host runtime is real source, everything else is generated. */
const RUNTIME_MODULE = "herp-widget";

/**
 * CommonJS packages expose their named exports only through the commonjs plugin's synthetic
 * namespace, which `export *` does not forward (the built facade would export `default` only).
 * For these the entry enumerates the names, taken from the installed package at build time.
 */
const CJS_SPECIFIERS = new Set(["react", "react-dom", "react/jsx-runtime"]);

const byFile = new Map(HERP_SHARED_MODULES.map((module) => [module.file, module]));

/** The runtime source file, relative to the web root. */
export const RUNTIME_SOURCE = `src/shared/${RUNTIME_MODULE}.ts`;

/** The module source of a generated shared entry. */
export async function sharedEntrySource(module: SharedModule, exportNames?: ReadonlyArray<string>): Promise<string> {
    const specifier = JSON.stringify(module.specifier);
    if (!CJS_SPECIFIERS.has(module.specifier)) {
        return `export * from ${specifier};\n${module.hasDefault ? `export { default } from ${specifier};\n` : ""}`;
    }
    // Node 23+ adds a "module.exports" key to a CommonJS namespace — only identifiers can be re-exported.
    const names = (exportNames ?? Object.keys(await import(module.specifier)))
        .filter((name) => name !== "default" && /^[A-Za-z_$][\w$]*$/.test(name));
    return [
        `import * as m from ${specifier};`,
        ...names.map((name) => `export const ${name} = m.${name};`),
        module.hasDefault ? "export default m.default ?? m;" : "",
        "",
    ].join("\n");
}

/**
 * Dev only: `/herp-shared/<file>.js` has no built file behind it, so the request is pointed at the
 * module Vite serves for it — the virtual entry (`/@id/__x00__…` is how Vite spells a `\0` id) or,
 * for the runtime, the source file. Vite transforms either like any module: bare imports become
 * the pre-bundled deps the host itself runs on, so a widget and the host share one instance.
 */
export function rewriteHerpSharedUrl(url: string): string | undefined {
    const match = /^\/herp-shared\/([\w-]+)\.js(\?.*)?$/.exec(url);
    if (!match || !byFile.has(match[1])) {
        return undefined;
    }
    const query = match[2] ?? "";
    if (match[1] === RUNTIME_MODULE) {
        return `/${RUNTIME_SOURCE}${query}`;
    }
    return `/@id/__x00__herp-shared:${match[1]}${query}`;
}

/**
 * The shared specifiers the dev server pre-bundles: all but the runtime (host source) and modules
 * marked `prebundle: false` — herp-ui and herp-times are workspace source (the "herp-source"
 * condition). herp-ui has CSS Modules, which esbuild's pre-bundling would cut off from hot reload.
 * Vite serves both as source like the host's own code, so a widget gets the same instance.
 */
export function herpSharedPrebundle(): string[] {
    return HERP_SHARED_MODULES
        .filter((module) => module.file !== RUNTIME_MODULE && module.prebundle !== false)
        .map((module) => module.specifier);
}

/** The rollup inputs for the shared entries, keyed so `[name].js` lands under `herp-shared/`. */
export function herpSharedInputs(root: string): Record<string, string> {
    const inputs: Record<string, string> = {};
    for (const module of HERP_SHARED_MODULES) {
        inputs[`herp-shared/${module.file}`] = module.file === RUNTIME_MODULE
            ? Path.resolve(root, RUNTIME_SOURCE)
            : `${INPUT_PREFIX}${module.file}`;
    }
    return inputs;
}

/**
 * Publishes the host's shared modules for app widgets.
 *
 * - build: one extra rollup entry per shared module, emitted unhashed as `herp-shared/<file>.js`
 *   (a facade re-exporting from the hashed chunk the host uses — one React, one MUI). The host's
 *   own chunks keep their hashed names. `preserveEntrySignatures: 'strict'` keeps the facades'
 *   exports, which Vite's default would strip.
 * - html: the import map that maps bare specifiers (`react`, `@mui/material`, `herp-widget`) to
 *   those urls. Vite moves it ahead of the first module script.
 * - dev: the url rewrite above, plus pre-bundling of shared deps the host source never imports
 *   directly, so a widget's first load does not trigger a re-optimization reload
 *   (`herpSharedPrebundle`).
 */
export function herpSharedPlugin(options: { root: string }): Plugin {
    const imports = sharedImportMap();

    return {
        name: "herp-shared",
        config: () => ({
            optimizeDeps: {
                include: herpSharedPrebundle(),
            },
            build: {
                rollupOptions: {
                    input: {
                        main: Path.resolve(options.root, "index.html"),
                        ...herpSharedInputs(options.root),
                    },
                    preserveEntrySignatures: "strict",
                    output: {
                        entryFileNames: (chunk) => (chunk.name.startsWith("herp-shared/") ? "[name].js" : "assets/[name]-[hash].js"),
                    },
                },
            },
        }),
        resolveId(id) {
            if (id.startsWith(INPUT_PREFIX)) {
                return VIRTUAL_PREFIX + id.slice(INPUT_PREFIX.length);
            }
            return null;
        },
        async load(id) {
            if (!id.startsWith(VIRTUAL_PREFIX)) {
                return null;
            }
            const module = byFile.get(id.slice(VIRTUAL_PREFIX.length));
            return module ? sharedEntrySource(module) : null;
        },
        transformIndexHtml: () => [
            {
                tag: "script",
                attrs: { type: "importmap" },
                children: JSON.stringify(imports),
                injectTo: "head-prepend",
            },
        ],
        configureServer(server) {
            server.middlewares.use((req, _res, next) => {
                const rewritten = rewriteHerpSharedUrl(req.url ?? "");
                if (rewritten) {
                    req.url = rewritten;
                }
                next();
            });
        },
    };
}

export { HERP_SHARED_URL_PREFIX };
