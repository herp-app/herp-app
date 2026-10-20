/**
 * @file Bridge contract between the native phone shell (WebView host) and the mobile entry page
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

/** Palette colours a task button may carry (the MUI palette names of a configured button). */
export type MobileTaskButtonColor = "primary" | "secondary" | "error" | "warning" | "success" | "info";

/**
 * One button of the open workflow task, drawn by the shell in its floating bar instead of the page.
 * `key` is the configured button key the shell echoes in `pressButton`; `label` is the final,
 * already translated text. Without `color` the shell uses its default (primary) tint. `icon` is a
 * Material icon name the shell may map to its own icon set or leave out. `primary` marks the main
 * action (the standard submit / acknowledge button), drawn filled; absent means a secondary button.
 */
export interface MobileTaskButton {
    key: string;
    label: string;
    color?: MobileTaskButtonColor;
    icon?: string;
    primary?: true;
}

/**
 * Shell → page. The token travels only in `init` and `token`; `expiresIn` is the remaining
 * lifetime in seconds as the shell measures it. `session` is the nonce the shell hands out in
 * `init`, echoed on every following message.
 */
export type MobileShellMessage =
    | { v: 1; type: "init"; session: string; token: string; expiresIn: number; tenant?: string; screen: MobileScreen; features: string[] }
    | { v: 1; type: "token"; session: string; requestId: string; token: string; expiresIn: number }
    | { v: 1; type: "tokenUnavailable"; session: string; requestId: string; reason: MobileTokenUnavailableReason }
    | { v: 1; type: "resume" | "back"; session: string }
    /**
     * The user tapped a button of the shell's task bar. `key` is one of the keys of the page's last
     * `taskButtons`; the page runs its normal submit flow for that button (validation included).
     */
    | { v: 1; type: "pressButton"; session: string; key: string }
    /**
     * How many CSS pixels at the bottom of the WebView the shell covers, measured from the WebView's
     * bottom edge: its own UI (the task bar) plus the keyboard below it when the bar rides on the
     * keyboard. The page subtracts what its visual viewport already leaves out (a keyboard the
     * WebView knows about), pads its scrollable content by the rest and keeps the focused field
     * above it. `0` when nothing covers it.
     */
    | { v: 1; type: "viewport"; session: string; bottomInset: number };

/** Page → shell. */
export type MobilePageMessage =
    | { v: 1; type: "ready"; screens: MobileScreenKind[]; features: string[] }
    | { v: 1; type: "loaded"; session: string; title?: string }
    | { v: 1; type: "requestToken"; session: string; requestId: string }
    | { v: 1; type: "submitted"; session: string; taskHid: string; button: string }
    | { v: 1; type: "navigate"; session: string; screen: MobileScreen }
    | { v: 1; type: "openExternal"; session: string; url: string }
    | { v: 1; type: "close"; session: string }
    /**
     * The page started a workflow job (a menu or markdown workflow button). The shell remembers
     * the job as fired on this phone, so a task it creates for the triggering device opens here.
     * `jobId` is opaque.
     */
    | { v: 1; type: "jobFired"; session: string; jobId: string }
    /**
     * The buttons of the open workflow task, drawn natively by the shell as a floating bar; the page
     * renders none itself. Sent again whenever the buttons or `busy` change; an empty list removes
     * the bar (task no longer open, screen left). `busy`: a press is running, the shell shows a
     * spinner on the pressed button and disables all of them.
     */
    | { v: 1; type: "taskButtons"; session: string; buttons: MobileTaskButton[]; busy: boolean }
    | { v: 1; type: "error"; session?: string; code: MobilePageErrorCode; message?: string };

export type MobileShellMessageType = MobileShellMessage["type"];
export type MobilePageMessageType = MobilePageMessage["type"];
