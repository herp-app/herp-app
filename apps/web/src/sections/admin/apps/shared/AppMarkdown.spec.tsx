import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "../../../../../test/util/test-utils";
import AppMarkdown from "./AppMarkdown";
import { docPageLinkResolver } from "./appDocs";

/**
 * @file Spec of the markdown an app ships (release notes, readme, docs pages). It never reaches
 * what the rest of the ui understands: `javascript:`, `herp-menu://`, a ref out of the folder and an
 * anchor stay plain text. Only http(s) links go out, in a new tab. A relative `.md` link to a page
 * of the app navigates inside the tab. Images render only from the bytes the package shipped,
 * resolved relative to the page.
 */

const PAGES = ["index.md", "guide/setup.md"];

describe("AppMarkdown", () => {
    it("keeps links dead that are no page and no http(s)", () => {
        const onNavigate = vi.fn();
        const { container } = render(<AppMarkdown
            markdown={"[js](javascript:alert(1)) [menu](herp-menu://Menu.1) [up](../outside.md) [anchor](#top)"}
            resolveLink={docPageLinkResolver(PAGES, "index.md")}
            onNavigate={onNavigate}
        />);

        expect(container.textContent).toContain("js");
        expect(container.textContent).toContain("menu");
        expect(container.textContent).toContain("up");
        expect(container.textContent).toContain("anchor");
        expect(container.querySelector("a")).toBeNull();
        expect(container.querySelector("button")).toBeNull();
        expect(onNavigate).not.toHaveBeenCalled();
    });

    it("opens http(s) links in a new tab", () => {
        render(<AppMarkdown markdown="[site](https://example.com)" />);
        const link = screen.getByText("site").closest("a");
        expect(link?.getAttribute("href")).toBe("https://example.com");
        expect(link?.getAttribute("target")).toBe("_blank");
        expect(link?.getAttribute("rel")).toContain("noopener");
    });

    it("navigates a relative .md link inside the tab", () => {
        const onNavigate = vi.fn();
        render(<AppMarkdown markdown="[setup](guide/setup.md)" resolveLink={docPageLinkResolver(PAGES, "index.md")} onNavigate={onNavigate} />);

        fireEvent.click(screen.getByText("setup"));
        expect(onNavigate).toHaveBeenCalledWith("guide/setup.md");
    });

    it("keeps a relative .md link dead without a resolver, like in a release note", () => {
        render(<AppMarkdown markdown="[setup](guide/setup.md)" />);
        expect(screen.getByText("setup").closest("a")).toBeNull();
    });

    it("shows a shipped image relative to the page, and the alt text for anything else", () => {
        const images = new Map([["guide/images/a.png", "data:image/png;base64,AAAA"]]);
        render(<AppMarkdown markdown={"![shipped](images/a.png) ![remote](https://example.com/x.png) ![gone](gone.png)"} images={images} baseDir="guide" />);

        expect(screen.getByAltText("shipped").getAttribute("src")).toBe("data:image/png;base64,AAAA");
        expect(screen.queryByAltText("remote")).toBeNull();
        expect(screen.getByText("[remote]")).toBeTruthy();
        expect(screen.getByText("[gone]")).toBeTruthy();
    });

    it("drops the attributes of a code block's info string", () => {
        const { container } = render(<AppMarkdown markdown={"```txt style=\"background:red\"\ncode\n```"} />);
        const code = container.querySelector("code");
        expect(code?.getAttribute("style")).toBeNull();
        expect(code?.textContent?.trim()).toBe("code");
    });

    it("renders no raw html", () => {
        const { container } = render(<AppMarkdown markdown={'<img src="https://example.com/x.png" onerror="alert(1)">'} />);
        expect(container.querySelector("img")).toBeNull();
    });
});
