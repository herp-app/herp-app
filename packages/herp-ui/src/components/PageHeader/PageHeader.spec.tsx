// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PageHeader } from "./PageHeader";

/**
 * @file Specs of the herp-ui PageHeader: a media or meta area whose only child shows nothing (an
 * empty target a page area may portal into later) takes no space, so it does not push the title
 * aside; with content it shows. jsdom does not apply the kit's layered styles, so the spec reads
 * the hiding rule from the CSS Module and checks that its selector matches exactly the empty areas.
 * Rendered with react-dom into jsdom (no Testing Library).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The selector of the rule that hides an area: the one rule with `display: none`. */
function hidingSelector(): string {
    // Vitest runs in the package folder; jsdom gives `import.meta.url` no file scheme.
    const css = readFileSync(join(process.cwd(), "src/components/PageHeader/PageHeader.module.css"), "utf-8");
    const rule = /([^{}]+)\{\s*display:\s*none;\s*\}/.exec(css);
    if (!rule) throw new Error("PageHeader.module.css has no rule with display: none");
    return rule[1].replace(/\/\*[\s\S]*?\*\//g, "").trim();
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

/** The area wrapper around the element with the given test id. */
function wrapperOf(testId: string): HTMLElement {
    const child = container.querySelector(`[data-testid="${testId}"]`);
    if (!child?.parentElement) throw new Error(`no wrapper for ${testId}`);
    return child.parentElement;
}

describe("PageHeader", () => {
    it("hides a media or meta area whose only child is empty", () => {
        act(() => root.render(<PageHeader title="Title" media={<div data-testid="media" />} meta={<div data-testid="meta" />} />));
        const selector = hidingSelector();
        expect(wrapperOf("media").matches(selector)).toBe(true);
        expect(wrapperOf("meta").matches(selector)).toBe(true);
    });

    it("shows a media or meta area with content", () => {
        act(() => root.render(<PageHeader title="Title" media={<div data-testid="media"><span>Picture</span></div>} meta={<div data-testid="meta">Chip</div>} />));
        const selector = hidingSelector();
        expect(wrapperOf("media").matches(selector)).toBe(false);
        expect(wrapperOf("meta").matches(selector)).toBe(false);
    });
});
