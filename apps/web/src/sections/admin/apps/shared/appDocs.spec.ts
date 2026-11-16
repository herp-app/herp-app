import type { IAppReleaseImage } from "herp-types";
import { describe, expect, it } from "vitest";
import { docImageMap, docImagesOf, docPageLinkResolver } from "./appDocs";

/**
 * @file Spec of the helpers of the readme and docs on the page of one app: the images of one part
 * (readme, docs, release) by their path inside that part, as data URIs, and the links of a docs
 * page. Only a relative `.md` link to a page the app ships navigates. A scheme, an anchor, a ref out
 * of the docs folder or a page that does not exist resolve to nothing.
 */

const image = (path: string): IAppReleaseImage => ({ path, mimeType: "image/png", content: "AAAA" });

describe("docImageMap", () => {
    it("keeps the images of one part, by their path inside it", () => {
        const map = docImageMap([image("readme/assets/a.png"), image("docs/b.png"), image("release/c.png")], "docs");
        expect([...map.entries()]).toEqual([["b.png", "data:image/png;base64,AAAA"]]);
    });

    it("is empty without images", () => {
        expect(docImageMap(undefined, "readme").size).toBe(0);
    });

    it("hands the images of one part on with their path inside it", () => {
        expect(docImagesOf([image("readme/a.png"), image("release/shots/b.png")], "release")).toEqual([image("shots/b.png")]);
    });
});

describe("docPageLinkResolver", () => {
    const pages = ["index.md", "guide/setup.md", "guide/use.md"];

    it("resolves a relative .md link to a page, relative to the page it is on", () => {
        expect(docPageLinkResolver(pages, "index.md")("guide/setup.md")).toBe("guide/setup.md");
        expect(docPageLinkResolver(pages, "guide/setup.md")("use.md")).toBe("guide/use.md");
        expect(docPageLinkResolver(pages, "guide/setup.md")("../index.md")).toBe("index.md");
        expect(docPageLinkResolver(pages, "guide/setup.md")("./use.md#step-2")).toBe("guide/use.md");
    });

    it("resolves nothing else", () => {
        const resolve = docPageLinkResolver(pages, "index.md");
        for (const href of ["javascript:alert(1)", "herp-menu://Menu.1", "https://example.com/a.md", "../outside.md", "#anchor", "missing.md", "guide/setup.txt", "/index.md"]) {
            expect(resolve(href)).toBeUndefined();
        }
    });
});
