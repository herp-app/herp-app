/**
 * Bridge contract between the native phone shell (WebView host) and the mobile entry page
 * (`/mobile.html`). Versioned with `v`; changes stay additive under `v: 1`, version skew is
 * handled through `ready.features` / `ready.screens` and `init.features`.
 *
 * Messages crossing the bridge are untrusted on both sides: read them only through
 * `parseMobileShellMessage` / `parseMobilePageMessage` from `herp-types/utils`.
 */

/** Protocol version of the bridge contract. */
export type MobileBridgeVersion = 1;

/** The screen the shell asks the page to show. Ids are hids. */
export type MobileScreen =
    | { kind: "task"; taskHid: string }
    | { kind: "display"; contentHid: string; displayHid?: string };

export type MobileScreenKind = MobileScreen["kind"];

/** Why the shell cannot hand out a token. */
export type MobileTokenUnavailableReason = "offline" | "sessionEnded";

/** Error codes the page reports to the shell. */
export type MobilePageErrorCode = "bootFailed" | "reloadRequired";

/**
 * Shell → page. The token travels only in `init` and `token`; `expiresIn` is the remaining
 * lifetime in seconds as the shell measures it. `session` is the nonce the shell hands out in
 * `init`, echoed on every following message.
 */
export type MobileShellMessage =
    | { v: 1; type: "init"; session: string; token: string; expiresIn: number; tenant?: string; screen: MobileScreen; features: string[] }
    | { v: 1; type: "token"; session: string; requestId: string; token: string; expiresIn: number }
    | { v: 1; type: "tokenUnavailable"; session: string; requestId: string; reason: MobileTokenUnavailableReason }
    | { v: 1; type: "resume" | "back"; session: string };

/** Page → shell. */
export type MobilePageMessage =
    | { v: 1; type: "ready"; screens: MobileScreenKind[]; features: string[] }
    | { v: 1; type: "loaded"; session: string; title?: string }
    | { v: 1; type: "requestToken"; session: string; requestId: string }
    | { v: 1; type: "submitted"; session: string; taskHid: string; button: string }
    | { v: 1; type: "navigate"; session: string; screen: MobileScreen }
    | { v: 1; type: "openExternal"; session: string; url: string }
    | { v: 1; type: "close"; session: string }
    | { v: 1; type: "error"; session?: string; code: MobilePageErrorCode; message?: string };

export type MobileShellMessageType = MobileShellMessage["type"];
export type MobilePageMessageType = MobilePageMessage["type"];
