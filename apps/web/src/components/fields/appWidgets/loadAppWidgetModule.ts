import type { ComponentType } from "react";
import { HERP_WIDGET_API_VERSION, apiMajor } from "herp-widget/version";

export type AppWidgetLoadErrorKind = "untrustedUrl" | "network" | "missingExport" | "versionMismatch";

/** Why a widget bundle could not be turned into a component; `kind` picks the user-facing notice. */
export class AppWidgetLoadError extends Error {
    constructor(public readonly kind: AppWidgetLoadErrorKind, message: string, public readonly cause?: unknown) {
        super(message);
        this.name = "AppWidgetLoadError";
    }
}

export interface LoadedAppWidget<P> {
    Component: ComponentType<P>;
    widgetApiVersion?: string;
    hasDataInput: boolean;
    rendersDocument: boolean;
}

export type ModuleImporter = (url: string) => Promise<Record<string, unknown>>;

/** Widget bundles are served by installed apps through the core's app proxy — nowhere else. */
export function isTrustedWidgetUrl(url: string): boolean {
    return /^\/apps\/[^/]+\/ui\/.+/.test(url);
}

function isComponent(candidate: unknown): candidate is ComponentType<unknown> {
    // Function components and classes are functions; `React.memo` / `forwardRef` results are objects.
    return typeof candidate === "function" || (typeof candidate === "object" && candidate !== null && "$$typeof" in candidate);
}

/**
 * A loader with a per-url module cache. A bundle is fetched once per page for every widget that
 * uses it; a failed fetch is forgotten so a later mount retries. Kept injectable so tests never
 * touch a real `import()`.
 */
export function createAppWidgetLoader(importer: ModuleImporter) {
    const modules = new Map<string, Promise<Record<string, unknown>>>();

    return async function loadAppWidgetModule<P>(url: string, exportName = "default"): Promise<LoadedAppWidget<P>> {
        if (!isTrustedWidgetUrl(url)) {
            throw new AppWidgetLoadError("untrustedUrl", `Widget url "${url}" is not served by an app`);
        }

        let pending = modules.get(url);
        if (!pending) {
            pending = importer(url).catch((error: unknown) => {
                modules.delete(url);
                throw new AppWidgetLoadError("network", `Widget bundle ${url} could not be loaded`, error);
            });
            modules.set(url, pending);
        }
        const module = await pending;

        const version = module.widgetApiVersion;
        if (typeof version === "string" && apiMajor(version) !== apiMajor(HERP_WIDGET_API_VERSION)) {
            throw new AppWidgetLoadError(
                "versionMismatch",
                `Widget ${url} was built for widget API ${version}, this host provides ${HERP_WIDGET_API_VERSION}`,
            );
        }

        const candidate = module[exportName];
        if (!isComponent(candidate)) {
            throw new AppWidgetLoadError("missingExport", `Widget bundle ${url} has no component export "${exportName}"`);
        }

        return {
            Component: candidate as ComponentType<P>,
            widgetApiVersion: typeof version === "string" ? version : undefined,
            hasDataInput: module.hasDataInput === true,
            rendersDocument: module.rendersDocument === true,
        };
    };
}

export const loadAppWidgetModule = createAppWidgetLoader((url) => import(/* @vite-ignore */ url));
