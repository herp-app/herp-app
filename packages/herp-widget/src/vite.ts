import type { Plugin, UserConfig } from "vite";
import react from "@vitejs/plugin-react";
import { HERP_SHARED_MODULES, isSharedSpecifier } from "./shared.js";

/**
 * @file The widget build preset of the SDK (`herp-widget/vite`): `defineWidgetConfig` builds one
 * stable-named ESM file per entry with every shared module left external, and the deep-import
 * guards refuse imports that would bundle a second copy of a shared library (MUI, herp-ui).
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

    return {
        plugins: [react(), muiDeepImportGuard(), herpUiDeepImportGuard()],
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
