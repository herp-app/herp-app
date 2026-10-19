import type { IMobileConnection, IMobileConnectionSettings } from "herp-types";
import { MOBILE_API_PATH, MOBILE_CONNECTION_MAX_NAME_LENGTH, MOBILE_CONNECTION_MAX_SSID_BYTES, parseMobileConnection } from "herp-types/mobile";

/**
 * @file Builds the QR payload (`IMobileConnection`) from `app.mobile` with fallbacks to the
 * browser's own api address, and checks it with the phone's own parser before it is shown.
 */

/** The parts of `window.location` the connection string falls back to. */
export type ConnectionLocation = Pick<Location, "hostname" | "origin">;

function withoutTrailingSlash(url: string): string {
    return url.replace(/\/+$/, "");
}

/**
 * Builds the QR payload a phone scans to pair with this instance.
 *
 * - `name` falls back to the browser's hostname.
 * - `local.url` falls back to the api base the browser itself talks to: `backendUri` (Config.backend_uri)
 *   resolved against the page origin. It never falls back to the plain origin, because the api may
 *   live on another host than the web app.
 * - `ssid` is left out when not configured. `cloud` is not filled until Cloud Connect can serve phones.
 */
export function buildConnectionString(
    settings: IMobileConnectionSettings | undefined,
    token: string,
    location: ConnectionLocation,
    backendUri: string,
): IMobileConnection {
    const name = settings?.name?.trim() || location.hostname;
    const localUrl = settings?.localUrl?.trim() || new URL(backendUri, location.origin).href;
    const ssid = settings?.ssid?.trim();

    return {
        v: 1,
        name,
        local: {
            url: withoutTrailingSlash(localUrl),
            ...(ssid ? { ssid } : {}),
        },
        token,
    };
}

export type ConnectionCheck = { ok: true; insecure: boolean } | { ok: false; error: string };

/**
 * Checks a built connection with the phone's own parser, which is stricter than the server
 * config (name and ssid length, `local.url` path exactly `/api`). A connection the phone would
 * reject is reported as a configuration error instead of being shown as a QR code that never
 * pairs. `insecure`: the url is http, which only development builds of the app accept.
 */
export function checkConnection(connection: IMobileConnection): ConnectionCheck {
    if (!parseMobileConnection(JSON.stringify(connection), { allowHttp: true })) {
        return {
            ok: false,
            error: `The phone connection settings are invalid. Check app.mobile.name (at most ${MOBILE_CONNECTION_MAX_NAME_LENGTH} characters), `
                + `app.mobile.ssid (at most ${MOBILE_CONNECTION_MAX_SSID_BYTES} bytes) and app.mobile.localUrl `
                + `(an https URL whose path is exactly ${MOBILE_API_PATH}, without query or hash).`,
        };
    }
    return { ok: true, insecure: connection.local.url.startsWith("http:") };
}
