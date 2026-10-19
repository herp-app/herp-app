import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { decideLink, installLinkGuard } from "./useLinkGuard";

/**
 * @file Unit tests of the link guard decisions and its click/window.open interception.
 */

const PAGE = { href: "https://herp.his/mobile.html?x=1", origin: "https://herp.his" };

describe("decideLink", () => {
    it.each([
        ["https://example.com/a", { kind: "external", url: "https://example.com/a" }],
        ["http://example.com/", { kind: "external", url: "http://example.com/" }],
        ["/api/assets/x/blob", { kind: "external", url: "https://herp.his/api/assets/x/blob" }],
        ["/", { kind: "external", url: "https://herp.his/" }],
        ["tel:+4930123", { kind: "external", url: "tel:+4930123" }],
        ["mailto:a@b.de", { kind: "external", url: "mailto:a@b.de" }],
        ["#section", { kind: "allow" }],
        ["/mobile.html#top", { kind: "allow" }],
        ["herp-menu://Menu.65f000000000000000000001", { kind: "allow" }],
        ["herp-mention://User.65f000000000000000000001", { kind: "allow" }],
        ["javascript:alert(1)", { kind: "block" }],
        ["data:text/html,hi", { kind: "block" }],
        ["blob:https://herp.his/1234", { kind: "block" }],
        ["sms:123", { kind: "block" }],
        ["http://[", { kind: "block" }],
    ])("%s", (href, expected) => {
        expect(decideLink(href, PAGE)).toEqual(expected);
    });

    it("treats the same path on another origin as foreign", () => {
        expect(decideLink("https://evil.example/mobile.html", PAGE)).toEqual({ kind: "external", url: "https://evil.example/mobile.html" });
    });
});

describe("installLinkGuard", () => {
    let uninstall: () => void = () => undefined;
    const openExternal = vi.fn<(url: string) => void>();
    const originalOpen = window.open;

    beforeEach(() => {
        window.history.replaceState(null, "", "/mobile.html");
        openExternal.mockReset();
        uninstall = installLinkGuard(openExternal);
    });

    afterEach(() => {
        uninstall();
        document.body.innerHTML = "";
    });

    function click(href: string, inner = false): MouseEvent {
        const anchor = document.createElement("a");
        anchor.setAttribute("href", href);
        const span = document.createElement("span");
        span.textContent = "link";
        anchor.appendChild(span);
        document.body.appendChild(anchor);
        const event = new MouseEvent("click", { bubbles: true, cancelable: true });
        (inner ? span : anchor).dispatchEvent(event);
        return event;
    }

    it("stops a foreign link and hands it to the shell", () => {
        const event = click("https://example.com/doc", true);
        expect(event.defaultPrevented).toBe(true);
        expect(openExternal).toHaveBeenCalledWith("https://example.com/doc");
    });

    it("stops a same-origin path other than the page", () => {
        const event = click("/content/shop/order");
        expect(event.defaultPrevented).toBe(true);
        expect(openExternal).toHaveBeenCalledWith(`${window.location.origin}/content/shop/order`);
    });

    it("hands tel: and mailto: to the shell", () => {
        expect(click("tel:+4930123").defaultPrevented).toBe(true);
        expect(click("mailto:a@b.de").defaultPrevented).toBe(true);
        expect(openExternal.mock.calls.map(([url]) => url)).toEqual(["tel:+4930123", "mailto:a@b.de"]);
    });

    it("stops other schemes without handing them on", () => {
        expect(click("javascript:void(0)").defaultPrevented).toBe(true);
        expect(openExternal).not.toHaveBeenCalled();
    });

    it("leaves in-page links and herp-* schemes alone, and lets React handlers still run", () => {
        // Stands in for React's root listener: records what the guard left, then keeps jsdom from
        // attempting the navigation.
        const seen: boolean[] = [];
        const handler = (event: MouseEvent) => {
            seen.push(event.defaultPrevented);
            event.preventDefault();
        };
        document.addEventListener("click", handler);
        click("#top");
        click("herp-menu://Menu.65f000000000000000000001");
        click("https://example.com/");
        expect(seen).toEqual([false, false, true]);
        document.removeEventListener("click", handler);
        expect(openExternal).toHaveBeenCalledTimes(1);
    });

    it("ignores clicks a handler already prevented", () => {
        const anchor = document.createElement("a");
        anchor.setAttribute("href", "https://example.com/");
        document.body.appendChild(anchor);
        const event = new MouseEvent("click", { bubbles: true, cancelable: true });
        event.preventDefault();
        anchor.dispatchEvent(event);
        expect(openExternal).not.toHaveBeenCalled();
    });

    it("routes window.open through the shell and never opens a window", () => {
        expect(window.open("https://example.com/x", "_blank")).toBeNull();
        expect(window.open("/mobile.html")).toBeNull();
        expect(window.open("javascript:alert(1)")).toBeNull();
        expect(openExternal.mock.calls.map(([url]) => url)).toEqual(["https://example.com/x"]);
    });

    it("restores window.open and stops guarding on uninstall", () => {
        uninstall();
        uninstall = () => undefined;
        expect(window.open).toBe(originalOpen);
        const anchor = document.createElement("a");
        anchor.setAttribute("href", "https://example.com/");
        document.body.appendChild(anchor);
        const event = new MouseEvent("click", { bubbles: true, cancelable: true });
        // jsdom does not navigate; keep the default from running anyway.
        anchor.addEventListener("click", (e) => e.preventDefault());
        anchor.dispatchEvent(event);
        expect(openExternal).not.toHaveBeenCalled();
    });
});
