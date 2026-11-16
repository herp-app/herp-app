import { sidecarAddress } from "herp-app";
import type { IGotenbergOptions } from "../pdf/gotenberg.js";
import { DEFAULT_TIMEOUT_MS, redactUrl } from "../pdf/gotenberg.js";

/**
 * @file Where the app finds Gotenberg and how long a render may take, as one pure function. The
 * order for the url: the setting `gotenbergUrl` (an own Gotenberg), then the sidecar the core
 * started (`HERP_SIDECAR_GOTENBERG_HOST` and `_PORT`), then the old way (`gotenbergUrl` in
 * config.json or `GOTENBERG_URL`), then `http://gotenberg:3000`, the short name of the sidecar in
 * the network of the app. The timeout comes from the setting, then from config.json, then the
 * default of the client. Basic auth is only sent when user and password are both set. Also the log
 * line about the Gotenberg in use (never with a password), and the options function the renderer
 * calls for every document.
 */

/** The app settings an admin sets on the app page in herp (the `settings` block of manifest.yml). */
export interface IPdfSettings {
    /** Only for an own Gotenberg instead of the sidecar. */
    gotenbergUrl?: string;
    /** Render budget per document in milliseconds. */
    timeoutMs?: number;
    basicAuthUser?: string;
    /** A secret setting: only the app reads it. Never log it. */
    basicAuthPassword?: string;
}

/** The old way, from config.json (`app` block). Still read, so existing installations keep working. */
export interface IPdfConfiguration {
    gotenbergUrl?: string;
    gotenbergTimeoutMs?: number;
}

/** Where the url came from, for the log line at start and after a settings change. */
export type GotenbergSource = "setting" | "sidecar" | "configuration" | "default";

export interface IGotenbergResolution {
    options: IGotenbergOptions;
    source: GotenbergSource;
}

/** The short name the gotenberg sidecar answers to in the network of the app. */
export const DEFAULT_GOTENBERG_URL = "http://gotenberg:3000";

/** The port of the sidecar in manifest.yml, used when the env does not name one. */
const SIDECAR_DEFAULT_PORT = "3000";

/** A text with content, trimmed, or undefined. */
function textOf(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** A positive number of milliseconds, or undefined. */
function durationOf(value: unknown): number | undefined {
    const number = typeof value === "string" && value.trim() ? Number(value) : value;
    return typeof number === "number" && Number.isFinite(number) && number > 0 ? number : undefined;
}

/** The url and where it came from. */
function urlOf(
    settings: IPdfSettings | undefined,
    configuration: IPdfConfiguration,
    env: Readonly<Record<string, string | undefined>>,
): { url: string; source: GotenbergSource } {
    const fromSetting = textOf(settings?.gotenbergUrl);
    if (fromSetting) {
        return { url: fromSetting, source: "setting" };
    }
    const sidecar = sidecarAddress("gotenberg", env);
    if (sidecar) {
        return { url: sidecar.url ?? `http://${sidecar.host}:${SIDECAR_DEFAULT_PORT}`, source: "sidecar" };
    }
    const fromConfiguration = textOf(configuration.gotenbergUrl) ?? textOf(env.GOTENBERG_URL);
    if (fromConfiguration) {
        return { url: fromConfiguration, source: "configuration" };
    }
    return { url: DEFAULT_GOTENBERG_URL, source: "default" };
}

/** The options the next render uses. Pure: the caller passes the current settings, config and env. */
export function resolveGotenberg(
    settings: IPdfSettings | undefined,
    configuration: IPdfConfiguration,
    env: Readonly<Record<string, string | undefined>>,
): IGotenbergResolution {
    const { url, source } = urlOf(settings, configuration, env);
    const timeoutMs = durationOf(settings?.timeoutMs) ?? durationOf(configuration.gotenbergTimeoutMs) ?? DEFAULT_TIMEOUT_MS;
    const user = textOf(settings?.basicAuthUser);
    // The password is taken as it is: spaces can be part of it.
    const password = typeof settings?.basicAuthPassword === "string" && settings.basicAuthPassword ? settings.basicAuthPassword : undefined;
    return {
        options: { url, timeoutMs, ...(user && password ? { basicAuth: { user, password } } : {}) },
        source,
    };
}

/** The log line about the Gotenberg in use. The url is redacted, and a password or auth header is never in it. */
export function describeGotenberg({ options, source }: IGotenbergResolution): string {
    const url = redactUrl(options.url);
    const withAuth = options.basicAuth !== undefined || url !== options.url;
    return `Gotenberg at ${url} (from the ${source}), timeout ${options.timeoutMs ?? DEFAULT_TIMEOUT_MS} ms`
        + (withAuth ? ", with basic auth" : "");
}

/** What the options function needs of the settings store: the settings for the next render. */
export interface ICurrentSettings {
    ensure(): Promise<IPdfSettings | undefined>;
}

/**
 * The options function for the renderer. It asks the store for every document, so a refresh after
 * a settings change (or after the max age) works for the next document. No closure keeps an old
 * url or password.
 */
export function gotenbergOptionsFrom(
    store: ICurrentSettings,
    configuration: () => IPdfConfiguration,
    env: Readonly<Record<string, string | undefined>>,
): () => Promise<IGotenbergOptions> {
    return async () => resolveGotenberg(await store.ensure(), configuration(), env).options;
}
