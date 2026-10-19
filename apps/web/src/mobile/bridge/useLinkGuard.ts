import { MOBILE_OPEN_EXTERNAL_PROTOCOLS } from "herp-types/utils";

/**
 * @file Link guard of the mobile entry: keeps the WebView's main frame on `/mobile.html` by
 * cancelling every other navigation (anchors, `window.open`) and handing http(s), tel and mailto
 * links to the shell as `openExternal`; other schemes are blocked.
 */

/** The one same-origin path the main frame may show. */
export const MOBILE_ENTRY_PATH = "/mobile.html";

/** What the guard does with a link target. */
export type LinkDecision =
    /** Leave it to the page: an in-page link (`/mobile.html#…`) or a `herp-*` scheme with its own handler. */
    | { kind: "allow" }
    /** Keep the main frame where it is and hand the url to the shell (`openExternal`). */
    | { kind: "external"; url: string }
    /** Keep the main frame where it is; nothing the shell may open (`javascript:`, `blob:`, …). */
    | { kind: "block" };

/** Decides a link target against the page's own location. */
export function decideLink(href: string, location: Pick<Location, "href" | "origin">): LinkDecision {
    let url: URL;
    try {
        url = new URL(href, location.href);
    } catch {
        return { kind: "block" };
    }
    if (url.protocol.startsWith("herp-")) return { kind: "allow" };
    if (url.origin === location.origin && url.pathname === MOBILE_ENTRY_PATH) return { kind: "allow" };
    if (MOBILE_OPEN_EXTERNAL_PROTOCOLS.includes(url.protocol)) return { kind: "external", url: url.href };
    return { kind: "block" };
}

type GuardWindow = Pick<Window, "addEventListener" | "removeEventListener" | "open" | "location">;

/** The anchor a click landed on, if any (an `<a href>` or an SVG `<a>`). */
function anchorOf(event: Event): HTMLAnchorElement | SVGAElement | undefined {
    for (const node of event.composedPath()) {
        if (node instanceof HTMLAnchorElement && node.hasAttribute("href")) return node;
        if (typeof SVGAElement !== "undefined" && node instanceof SVGAElement && node.href.baseVal) return node;
    }
    return undefined;
}

function hrefOf(anchor: HTMLAnchorElement | SVGAElement): string {
    return anchor instanceof HTMLAnchorElement ? anchor.href : anchor.href.baseVal;
}

/**
 * Keeps the main frame on `/mobile.html`. A capture-phase click listener stops (preventDefault)
 * every anchor that would leave it — a foreign origin, another same-origin path, `tel:` /
 * `mailto:` — and hands http(s), tel and mailto targets to the shell via `openExternal`; any other
 * scheme is just stopped. `window.open` gets the same hand-off and never opens a window. `herp-*`
 * schemes and in-page links pass untouched.
 *
 * Propagation is not stopped: React handlers on the anchor still run, and a router link sees the
 * prevented default and does not navigate. Without the guard a markdown link would navigate the
 * WebView away from the page. Returns the uninstall.
 */
export function installLinkGuard(openExternal: (url: string) => void, win: GuardWindow = window): () => void {
    const onClick = (event: MouseEvent) => {
        if (event.defaultPrevented) return;
        const anchor = anchorOf(event);
        if (!anchor) return;
        const decision = decideLink(hrefOf(anchor), win.location);
        if (decision.kind === "allow") return;
        event.preventDefault();
        if (decision.kind === "external") openExternal(decision.url);
    };

    const originalOpen = win.open;
    const guardedOpen: Window["open"] = (url) => {
        if (url === undefined || url === "") return null;
        const decision = decideLink(String(url), win.location);
        if (decision.kind === "external") openExternal(decision.url);
        return null;
    };

    win.addEventListener("click", onClick, true);
    win.open = guardedOpen;

    return () => {
        win.removeEventListener("click", onClick, true);
        if (win.open === guardedOpen) win.open = originalOpen;
    };
}
