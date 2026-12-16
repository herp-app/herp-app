/**
 * @file Types of pairing the phone app with an instance: connection settings, pairing token and
 * device session.
 */

/**
 * Mobile app pairing: a signed-in browser mints a short-lived one-time token, renders it
 * together with the instance's connection settings as a QR code, and the phone exchanges
 * the token for its own device session.
 */

/** Instance connection settings the browser puts into the QR code (server config `app.mobile`). */
export interface IMobileConnectionSettings {
    /** Display name of the instance on the phone. The browser falls back to its hostname. */
    name?: string;
    /** WLAN SSID in which the phone uses `localUrl`. */
    ssid?: string;
    /** API base URL inside the local network, e.g. `https://herp.his/api`. */
    localUrl?: string;
}

/** The QR payload (connection string) the phone scans. */
export interface IMobileConnection {
    v: 1;
    name: string;
    local: {
        /** API base URL inside the local network. */
        url: string;
        ssid?: string;
    };
    /** Public cloud address, added once Cloud Connect exposes instances to phones. */
    cloud?: {
        name: string;
    };
    /** One-time pairing token. */
    token: string;
}

export interface IPairingTokenRequest {
    /** The signed-in user's password, re-entered before the QR code is shown. */
    password: string;
}

export interface IPairingTokenResponse {
    token: string;
    /** Seconds until the token expires. */
    expiresIn: number;
    settings: IMobileConnectionSettings;
}

export type PairingStatus = "pending" | "consumed" | "none";

export interface IPairingStatus {
    status: PairingStatus;
    /** Device name of the phone that consumed the token. */
    deviceName?: string;
}

export interface IPairRequest {
    token: string;
    deviceName: string;
}

export interface IPairResponse {
    /** Access token. */
    token: string;
    refreshToken: string;
    /** ISO date at which the device session ends. */
    refreshExpiresAt: string;
    /** Tenant the browser was working in when the token was minted. */
    tenant?: string;
}

/** Body of refresh/logout for clients without cookies. */
export interface IRefreshTokenBody {
    refreshToken?: string;
}

/**
 * A scanned connection string after `parseMobileConnection`: validated, with unknown fields and
 * `cloud` dropped, and the addresses the phone shell needs derived from `local.url`.
 */
export interface IMobileConnectionTarget {
    v: 1;
    /** Display name of the instance, control characters stripped. */
    name: string;
    /** WLAN SSID from the QR code; only shown as a hint. */
    ssid?: string;
    /** One-time pairing token. */
    token: string;
    /** API base URL (`<origin>/api`). */
    apiBase: string;
    /** Origin of the API and of the mobile entry page. */
    origin: string;
    /** URL of the mobile entry page (`<origin>/mobile.html`). */
    pageUrl: string;
}

export interface IParseMobileConnectionOptions {
    /** Accept `http:` API URLs. True in dev builds only; release builds are https-only. */
    allowHttp?: boolean;
}
