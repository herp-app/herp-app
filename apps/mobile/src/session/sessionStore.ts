import { MOBILE_API_PATH, MOBILE_PAGE_PATH } from "herp-types/mobile";

/**
 * @file The phone's persisted device session (plan §3 "Storage"). Only the refresh token and what is
 * needed to reach the server again are stored; the access token and the user info stay in memory.
 *
 * Pure module: the key-value backend is injected. On the device it is expo-secure-store
 * (`createSecureStoreBackend` in `./secureStoreBackend`), in tests a fake.
 */

/** Secure-store key of the session. */
export const SESSION_STORE_KEY = "herp.session.v1";

/** Upper bound for the stored JSON; anything larger is treated as corrupt. */
const MAX_STORED_BYTES = 16 * 1024;

export interface IStoredSession {
    v: 1;
    /** Display name of the instance (from the QR code). */
    name: string;
    /** API base URL, `<origin>/api`. */
    apiBase: string;
    /** WLAN SSID from the QR code; only shown as a hint. */
    ssid?: string;
    /** Name this device paired with; it is the row an admin revokes under Devices. */
    deviceName: string;
    refreshToken: string;
    /** ISO date at which the device session ends. */
    refreshExpiresAt: string;
    /** Tenant the pairing browser was working in. */
    tenant?: string;
    /** `Application.getInstallationTimeAsync()` in ms at pairing; absent when it was unknown. */
    installTime?: number;
}

/** The subset of expo-secure-store the store needs. */
export interface ISecureKeyValue {
    getItemAsync(key: string): Promise<string | null>;
    setItemAsync(key: string, value: string): Promise<void>;
    deleteItemAsync(key: string): Promise<void>;
}

export interface ISessionStore {
    /** The stored session; undefined when there is none. A corrupt entry is deleted. */
    load(): Promise<IStoredSession | undefined>;
    save(session: IStoredSession): Promise<void>;
    /** Deletes the stored session. Never rejects. */
    clear(): Promise<void>;
}

/** Addresses of a server, all derived from its API base. */
export interface IServerEndpoints {
    /** `<origin>/api` */
    apiBase: string;
    origin: string;
    /** `<origin>/mobile.html` */
    pageUrl: string;
}

/**
 * The endpoints for a stored API base, or undefined when it is not a canonical `<origin>/api`
 * URL (https, or http with `allowHttp`; no userinfo, query or hash).
 */
export function endpointsFromApiBase(apiBase: string, options: { allowHttp?: boolean } = {}): IServerEndpoints | undefined {
    let url: URL;
    try {
        url = new URL(apiBase);
    } catch {
        return undefined;
    }
    const protocolOk = url.protocol === "https:" || (options.allowHttp === true && url.protocol === "http:");
    if (!protocolOk || url.username || url.password || url.search || url.hash || url.pathname !== MOBILE_API_PATH) {
        return undefined;
    }
    const origin = url.origin;
    if (`${origin}${MOBILE_API_PATH}` !== apiBase) return undefined;
    return { apiBase, origin, pageUrl: `${origin}${MOBILE_PAGE_PATH}` };
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.length > 0;
}

/** A stored session read back: validated field by field, unknown fields dropped. */
export function parseStoredSession(raw: string | null | undefined): IStoredSession | undefined {
    if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_STORED_BYTES) return undefined;
    let value: unknown;
    try {
        value = JSON.parse(raw);
    } catch {
        return undefined;
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
    const fields = value as Record<string, unknown>;
    if (fields.v !== 1) return undefined;
    const { name, apiBase, ssid, deviceName, refreshToken, refreshExpiresAt, tenant, installTime } = fields;
    if (!isNonEmptyString(name) || !isNonEmptyString(apiBase) || !isNonEmptyString(deviceName)
        || !isNonEmptyString(refreshToken) || !isNonEmptyString(refreshExpiresAt)) {
        return undefined;
    }
    if (ssid !== undefined && !isNonEmptyString(ssid)) return undefined;
    if (tenant !== undefined && !isNonEmptyString(tenant)) return undefined;
    if (installTime !== undefined && (typeof installTime !== "number" || !Number.isFinite(installTime))) return undefined;
    return {
        v: 1,
        name,
        apiBase,
        ...(ssid !== undefined ? { ssid } : {}),
        deviceName,
        refreshToken,
        refreshExpiresAt,
        ...(tenant !== undefined ? { tenant } : {}),
        ...(installTime !== undefined ? { installTime } : {}),
    };
}

export function serializeStoredSession(session: IStoredSession): string {
    const { v, name, apiBase, ssid, deviceName, refreshToken, refreshExpiresAt, tenant, installTime } = session;
    return JSON.stringify({ v, name, apiBase, ssid, deviceName, refreshToken, refreshExpiresAt, tenant, installTime });
}

/**
 * Whether a stored session belongs to an earlier installation of the app. iOS keeps keychain
 * entries across a reinstall, so a reinstalled app would otherwise come back signed in. Unknown
 * install times on either side never count as a mismatch.
 */
export function isFromOtherInstallation(session: IStoredSession, currentInstallTime: number | undefined): boolean {
    if (session.installTime === undefined || currentInstallTime === undefined) return false;
    return session.installTime !== currentInstallTime;
}

export function createSessionStore(backend: ISecureKeyValue): ISessionStore {
    const clear = async (): Promise<void> => {
        try {
            await backend.deleteItemAsync(SESSION_STORE_KEY);
        } catch {
            // Nothing left to do: a failed delete leaves the entry, the next load reads it again.
        }
    };

    return {
        async load() {
            let raw: string | null;
            try {
                raw = await backend.getItemAsync(SESSION_STORE_KEY);
            } catch {
                // An unreadable keychain entry (e.g. restored from another device) is gone for good.
                await clear();
                return undefined;
            }
            if (raw === null) return undefined;
            const session = parseStoredSession(raw);
            if (!session) await clear();
            return session;
        },
        async save(session) {
            await backend.setItemAsync(SESSION_STORE_KEY, serializeStoredSession(session));
        },
        clear,
    };
}
