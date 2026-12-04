/**
 * @file The shared-module list of the widget SDK: which bare specifiers a widget bundle leaves to
 * the host's import map, the urls the host serves them at, and the import map itself.
 */

/**
 * The modules a widget bundle shares with the host web app instead of bundling its own copy.
 *
 * A widget must render with the host's React, MUI and herp-ui instances (hooks and React contexts
 * such as MUI's theme only work within one instance), so these are `external` in the widget build
 * and resolved in the browser through the import map the host publishes: every specifier maps to a
 * stable url the host serves from its own build (`/herp-shared/<file>.js`).
 *
 * `herp-widget` is the runtime contract itself: the host implements it, the widget imports it.
 *
 * `herp-ui` is herp's component kit, shared next to MUI during the transition. The host loads its
 * stylesheet once, so a widget importing herp-ui ships neither the components nor their CSS.
 *
 * `herp-times` is herp's time core (zones, days, formatting in a zone). A widget takes the display
 * zone from `useDisplayTimeZone()` of `herp-widget` and gives it to these functions, so it shows
 * dates like the host and never in the browser zone. Like herp-ui it is workspace source the host
 * compiles, so it is not pre-bundled.
 *
 * Deliberately not shared (a widget bundles them): `@mui/icons-material` (per icon, needs only
 * `@mui/material/utils`), lodash, date-fns, react-router.
 */
export interface SharedModule {
    /** The bare import specifier as written in widget code. */
    specifier: string;
    /** The file name under `/herp-shared/`, without extension. */
    file: string;
    /** Whether the module has a default export the shared entry must forward. */
    hasDefault: boolean;
    /**
     * Whether the host's dev server pre-bundles the module with esbuild (`optimizeDeps.include`),
     * so a widget's first load does not trigger a re-optimization. Default true. False for a
     * workspace package the host compiles from source, which Vite serves as source anyway
     * (herp-ui because of CSS Modules and hot reload, and herp-times).
     */
    prebundle?: boolean;
}

export const HERP_SHARED_MODULES: ReadonlyArray<SharedModule> = [
    { specifier: "react", file: "react", hasDefault: true },
    { specifier: "react/jsx-runtime", file: "react-jsx-runtime", hasDefault: false },
    { specifier: "react-dom", file: "react-dom", hasDefault: true },
    { specifier: "@mui/material", file: "mui-material", hasDefault: false },
    { specifier: "@mui/material/styles", file: "mui-material-styles", hasDefault: false },
    { specifier: "@mui/material/utils", file: "mui-material-utils", hasDefault: false },
    { specifier: "@emotion/react", file: "emotion-react", hasDefault: false },
    { specifier: "@emotion/styled", file: "emotion-styled", hasDefault: true },
    { specifier: "jotai", file: "jotai", hasDefault: false },
    { specifier: "@tanstack/react-query", file: "tanstack-react-query", hasDefault: false },
    { specifier: "herp-ui", file: "herp-ui", hasDefault: false, prebundle: false },
    { specifier: "herp-times", file: "herp-times", hasDefault: false, prebundle: false },
    { specifier: "herp-widget", file: "herp-widget", hasDefault: false },
];

export const HERP_SHARED_URL_PREFIX = "/herp-shared/";

/** The url the host serves a shared module at. */
export function sharedUrl(file: string): string {
    return `${HERP_SHARED_URL_PREFIX}${file}.js`;
}

/** The import map the host publishes: bare specifier → shared url. */
export function sharedImportMap(): { imports: Record<string, string> } {
    const imports: Record<string, string> = {};
    for (const module of HERP_SHARED_MODULES) {
        imports[module.specifier] = sharedUrl(module.file);
    }
    return { imports };
}

export function isSharedSpecifier(id: string): boolean {
    return HERP_SHARED_MODULES.some((module) => module.specifier === id);
}
