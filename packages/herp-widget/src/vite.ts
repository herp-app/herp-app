import type { Plugin, UserConfig } from "vite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { HERP_SHARED_MODULES, isSharedSpecifier } from "./shared.js";

/**
 * @file The widget build preset of the SDK (`herp-widget/vite`): `defineWidgetConfig` builds one
 * stable-named ESM file per entry with every shared module left external, and the deep-import
 * guards refuse imports that would bundle a second copy of a shared library (MUI, herp-ui).
 * A widget styles itself with CSS Modules: the preset scopes their class names to the app, puts
 * their CSS into the `herp.widgets` layer and bundles it into the widget's JS, which injects it
 * into the host once when it loads — the host never loads a CSS file of a widget. Global CSS is
 * refused, it would style the whole host.
 */

export interface WidgetBuildOptions {
    /**
     * Widget entry files, keyed by output name: `{ price: "src/widgets/price.tsx" }` becomes
     * `<outDir>/price.js`. A single string is emitted as `widget.js`.
     */
    entry: string | Record<string, string>;
    /** Where the bundles go — the folder the app serves under its UI root, e.g. `build/ui/widgets`. */
    outDir: string;
    sourcemap?: boolean;
    /**
     * The prefix of the widget's CSS class names, so two apps never share a class. Default: the
     * `name` of the package.json in the folder the build runs in.
     */
    appName?: string;
}

/** The layer the widgets' CSS goes into: after the kit's layers, so a widget may style kit parts it renders. */
export const WIDGET_CSS_LAYER = "herp.widgets";

/** The app's name from the package.json the build runs next to, as a class-name prefix. */
function packageName(): string {
    try {
        const name = (JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { name?: unknown }).name;
        return typeof name === "string" ? name : "widget";
    } catch {
        return "widget";
    }
}

/** A class-name prefix: letters, digits, `_` and `-` only (a scope like `@herp/` is dropped). */
function classPrefix(name: string): string {
    return name.replace(/^@[^/]+\//, "").replace(/[^A-Za-z0-9_-]/g, "_");
}

/** `true` for a plain stylesheet import (`./x.css`), `false` for a CSS Module or a CSS query (`?raw`). */
function isGlobalCssImport(id: string): boolean {
    if (id.includes("?")) return false;
    return id.endsWith(".css") && !id.endsWith(".module.css");
}

/**
 * Refuses global CSS from widget code: a plain stylesheet would style the whole host. `herp-ui/styles.css`
 * becomes an empty module — the host loads the kit's stylesheet itself, a second copy would only
 * repeat it.
 */
export function widgetGlobalCssGuard(): Plugin {
    const EMPTY = "\0herp-widget:empty-kit-styles";
    return {
        name: "herp-widget:global-css-guard",
        enforce: "pre",
        resolveId(id, importer) {
            if (id === "herp-ui/styles.css") return EMPTY;
            if (importer && isGlobalCssImport(id)) {
                this.error(`"${id}" is global CSS, which would style the whole host. Use a CSS Module `
                    + `("*.module.css"): the widget build scopes it to the app and bundles it into the widget.`);
            }
            return null;
        },
        load(id) {
            return id === EMPTY ? "" : null;
        },
    };
}

/**
 * Bundles the widget's CSS into its JS: every CSS file of the build is removed from the output (the
 * host would never load it) and the entry chunks inject it once, in the widgets layer, as a
 * `<style>` element named after the app.
 */
export function widgetCssInjection(appName: string): Plugin {
    return {
        name: "herp-widget:css-injection",
        apply: "build",
        enforce: "post",
        generateBundle(_options, bundle) {
            const css: string[] = [];
            for (const [file, output] of Object.entries(bundle)) {
                if (output.type === "asset" && file.endsWith(".css")) {
                    css.push(typeof output.source === "string" ? output.source : new TextDecoder().decode(output.source));
                    delete bundle[file];
                }
            }
            if (css.length === 0) return;
            const id = `herp-widget-css-${classPrefix(appName)}`;
            const text = `@layer ${WIDGET_CSS_LAYER} {\n${css.join("\n")}\n}`;
            // Injected once per app, even when several entries of the app are loaded. Appended, so
            // the source map of the widget's own code keeps its lines; it runs when the module
            // loads, before the host renders a component of it.
            const inject = `\n(() => { if (typeof document === "undefined" || document.getElementById(${JSON.stringify(id)})) return; `
                + `const style = document.createElement("style"); style.id = ${JSON.stringify(id)}; `
                + `style.textContent = ${JSON.stringify(text)}; document.head.appendChild(style); })();\n`;
            for (const output of Object.values(bundle)) {
                if (output.type === "chunk" && output.isEntry) output.code = output.code + inject;
            }
        },
    };
}

/** A deep import the widget build refuses: the ids it matches and the error it reports. */
interface DeepImportRule {
    /** The guard plugin's name. */
    name: string;
    pattern: RegExp;
    message: (id: string) => string;
}

/**
 * MUI deep imports (`@mui/material/Button`, `@mui/system`, …) are not on the shared list, so they
 * would be bundled — and with them a second ThemeContext that never sees the host's theme. The
 * failure is silent (unstyled or wrongly themed components), so it is refused at build time.
 */
const MUI_DEEP_IMPORT: DeepImportRule = {
    name: "herp-widget:mui-deep-import-guard",
    pattern: /^@mui\/(material\/(?!styles$|utils$)|system|base|styled-engine|private-theming|utils)/,
    message: (id) => `"${id}" would bundle a second copy of MUI into the widget. Import from "@mui/material" `
        + `(or "@mui/material/styles" / "@mui/material/utils"), which the host shares.`,
};

/**
 * herp-ui subpath imports (`herp-ui/tokens`, any later subpath export) are not shared either: they
 * would bundle a copy of kit code next to the host's — for a component, without its CSS Modules,
 * which the host never loads from a widget (unstyled, silently). Everything a widget may use comes
 * from `herp-ui` itself, `herpTokens` included. Only `herp-ui/styles.css` passes: the host loads
 * the kit's stylesheet anyway, and a copy the widget build emits next to the bundle is never loaded.
 */
const HERP_UI_DEEP_IMPORT: DeepImportRule = {
    name: "herp-widget:herp-ui-deep-import-guard",
    pattern: /^herp-ui\/(?!styles\.css$)/,
    message: (id) => `"${id}" would bundle a second copy of herp-ui into the widget. Import from "herp-ui", `
        + `which the host shares.`,
};

const DEEP_IMPORT_RULES: ReadonlyArray<DeepImportRule> = [MUI_DEEP_IMPORT, HERP_UI_DEEP_IMPORT];

/** Refuses the rule's imports from the widget's own code; dependencies in node_modules may use them. */
function deepImportGuard(rule: DeepImportRule): Plugin {
    return {
        name: rule.name,
        resolveId(id, importer) {
            if (rule.pattern.test(id) && importer && !importer.includes("node_modules")) {
                this.error(rule.message(id));
            }
            return null;
        },
    };
}

export function muiDeepImportGuard(): Plugin {
    return deepImportGuard(MUI_DEEP_IMPORT);
}

export function herpUiDeepImportGuard(): Plugin {
    return deepImportGuard(HERP_UI_DEEP_IMPORT);
}

/**
 * The error the widget build reports when widget code imports `id`, or undefined when it may —
 * for tooling and tests.
 */
export function deepImportError(id: string): string | undefined {
    return DEEP_IMPORT_RULES.find((rule) => rule.pattern.test(id))?.message(id);
}

/**
 * The Vite configuration for a widget bundle: one ESM file per entry, stable file names, and
 * every shared module left as a bare import for the host's import map to resolve.
 *
 * Usage in an app: `vite.widgets.config.ts` exporting `defineWidgetConfig({...})`, built with
 * `vite build -c vite.widgets.config.ts` (add `--watch` while developing).
 */
export function defineWidgetConfig(options: WidgetBuildOptions): UserConfig {
    const entry = typeof options.entry === "string" ? { widget: options.entry } : options.entry;
    const appName = options.appName ?? packageName();

    return {
        plugins: [react(), muiDeepImportGuard(), herpUiDeepImportGuard(), widgetGlobalCssGuard(), widgetCssInjection(appName)],
        css: {
            // CSS Modules only, scoped to the app: `<app>_<class>_<hash>`.
            modules: { generateScopedName: `${classPrefix(appName)}_[local]_[hash:base64:5]` },
        },
        define: {
            // Widgets run inside the host's production bundle; React's development checks would
            // be a second, noisier React in the same page.
            "process.env.NODE_ENV": JSON.stringify("production"),
        },
        build: {
            outDir: options.outDir,
            emptyOutDir: true,
            sourcemap: options.sourcemap ?? true,
            minify: false,
            // CommonJS dependencies (`@mui/icons-material/<Icon>`, which requires `@mui/material/utils`
            // and `react/jsx-runtime`) reach the shared modules through `require()`. Rollup treats
            // externals as CommonJS unless told otherwise and emits a default import
            // (`import utils from "@mui/material/utils"`), which the host's ESM entries do not
            // provide — the browser refuses the whole bundle at link time. The shared modules are
            // ESM: a namespace import with the CommonJS interop wrapper works for both shapes.
            commonjsOptions: {
                esmExternals: (id) => isSharedSpecifier(id),
            },
            lib: {
                entry,
                formats: ["es"],
                fileName: (_format, name) => `${name}.js`,
            },
            rollupOptions: {
                external: (id) => isSharedSpecifier(id),
                output: {
                    entryFileNames: "[name].js",
                    chunkFileNames: "chunks/[name]-[hash].js",
                    assetFileNames: "assets/[name]-[hash][extname]",
                },
            },
        },
    };
}

/** The specifiers `defineWidgetConfig` treats as external, for tooling and tests. */
export const WIDGET_EXTERNALS: ReadonlyArray<string> = HERP_SHARED_MODULES.map((module) => module.specifier);
