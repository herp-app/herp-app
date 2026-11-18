import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { canPlacePageArea, layoutChildRegions, pageAreaViolations } from "./layoutPageAreas.js";
import type { ILayoutElement, ILayoutRegion, PageAreaKind } from "../ILayout.js";

/**
 * @file Specs of the page-area rule: root-level page areas pass, page areas nested in any block
 * report `nested` with their yml path, a repeated area reports `duplicate`, and the designer's
 * `canPlacePageArea` guard honours the root-only rule and the id being moved.
 */

const region = (id: string, elements: ILayoutElement[] = []): ILayoutRegion => ({ id, layout: "stack", elements });
const slot = (id: string): ILayoutElement => ({ slot: { id } });
const pageArea = (id: string, area: PageAreaKind, elements: ILayoutElement[] = []): ILayoutElement =>
    ({ pageArea: { id, props: { area, region: region(`${id}-region`, elements) } } });

describe("layoutChildRegions", () => {
    it("returns the regions of every block kind", () => {
        const inner = region("inner");
        assert.deepEqual(layoutChildRegions({ region: { ...inner } }), [inner]);
        assert.deepEqual(layoutChildRegions({ fieldset: { id: "f", props: { label: "F", region: inner } } }), [inner]);
        assert.deepEqual(layoutChildRegions({ wrapper: { id: "w", props: { region: inner } } }), [inner]);
        assert.deepEqual(layoutChildRegions({ collapse: { id: "c", props: { title: "C", region: inner } } }), [inner]);
        assert.deepEqual(layoutChildRegions({ fixToTop: { id: "x", props: { region: inner } } }), [inner]);
        assert.deepEqual(layoutChildRegions({ pageArea: { id: "p", props: { area: "headerMedia", region: inner } } }), [inner]);
        const second = region("second");
        assert.deepEqual(layoutChildRegions({ tabs: { id: "t", props: { tabs: [{ id: "a", label: "A", region: inner }, { id: "b", label: "B", region: second }] } } }), [inner, second]);
        assert.deepEqual(layoutChildRegions(slot("s")), []);
        assert.deepEqual(layoutChildRegions({ heading: { id: "h", props: { text: "H", level: 2 } } }), []);
    });
});

describe("pageAreaViolations", () => {
    it("accepts one page area of each kind at the root", () => {
        const root = region("root", [pageArea("media", "headerMedia", [slot("a")]), pageArea("meta", "headerMeta"), slot("b")]);
        assert.deepEqual(pageAreaViolations(root), []);
    });

    it("reports page areas nested in a fieldset, wrapper, region, collapse or fixToTop", () => {
        const nested = pageArea("nested", "headerMedia");
        const blocks: Array<[ILayoutElement, Array<string | number>]> = [
            [{ fieldset: { id: "f", props: { label: "F", region: region("r", [nested]) } } }, ["fieldset", "props", "region"]],
            [{ wrapper: { id: "w", props: { region: region("r", [nested]) } } }, ["wrapper", "props", "region"]],
            [{ region: region("r", [nested]) }, ["region"]],
            [{ collapse: { id: "c", props: { title: "C", region: region("r", [nested]) } } }, ["collapse", "props", "region"]],
            [{ fixToTop: { id: "x", props: { region: region("r", [nested]) } } }, ["fixToTop", "props", "region"]],
            [pageArea("outer", "headerMeta", [nested]), ["pageArea", "props", "region"]],
        ];
        for (const [block, segments] of blocks) {
            const violations = pageAreaViolations(region("root", [slot("s"), block]));
            const expectedPath = ["root", "elements", 1, ...segments, "elements", 0];
            assert.deepEqual(violations, [{ path: expectedPath, id: "nested", area: "headerMedia", reason: "nested" }]);
        }
    });

    it("reports a page area nested in a tab with the tab's path", () => {
        const root = region("root", [slot("s"), slot("t"), { tabs: { id: "tabs", props: { tabs: [{ id: "a", label: "A", region: region("ra", [slot("x"), pageArea("p", "headerMedia")]) }] } } }]);
        assert.deepEqual(pageAreaViolations(root), [{
            path: ["root", "elements", 2, "tabs", "props", "tabs", 0, "region", "elements", 1],
            id: "p",
            area: "headerMedia",
            reason: "nested",
        }]);
    });

    it("reports the second page area of the same kind as duplicate", () => {
        const root = region("root", [pageArea("one", "headerMedia"), slot("s"), pageArea("two", "headerMedia")]);
        assert.deepEqual(pageAreaViolations(root), [{ path: ["root", "elements", 2], id: "two", area: "headerMedia", reason: "duplicate" }]);
    });
});

describe("canPlacePageArea", () => {
    const root = region("root", [pageArea("media", "headerMedia"), slot("s")]);

    it("only allows drops directly into the root", () => {
        assert.equal(canPlacePageArea(root, "headerMeta", true), true);
        assert.equal(canPlacePageArea(root, "headerMeta", false), false);
    });

    it("refuses a second page area of a kind unless it is the one being moved", () => {
        assert.equal(canPlacePageArea(root, "headerMedia", true), false);
        assert.equal(canPlacePageArea(root, "headerMedia", true, "media"), true);
        assert.equal(canPlacePageArea(root, "headerMedia", true, "other"), false);
    });
});
