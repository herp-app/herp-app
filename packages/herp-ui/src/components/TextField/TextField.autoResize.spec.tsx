// @vitest-environment jsdom
import * as React from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TextField, type TextFieldProps } from "./TextField";

/**
 * @file Specs of the multiline TextField that grows with its text (`autoResize`): the textarea is
 * marked for the stylesheet and carries its lowest and highest number of lines, and the stylesheet
 * lets the browser size it by its content (`field-sizing: content`) between the two. No script
 * measures the text. jsdom lays out nothing, so the growth itself is read from the CSS Module.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    React.act(() => root.unmount());
    container.remove();
});

async function render(props: TextFieldProps): Promise<void> {
    await React.act(async () => {
        root.render(<TextField label="Notes" {...props} />);
    });
}

function getTextarea(): HTMLTextAreaElement {
    const textarea = container.querySelector("textarea");
    if (!textarea) {
        throw new Error("TextField rendered no <textarea>");
    }
    return textarea;
}

/** The stylesheet without comments. Vitest runs in the package folder. */
const css = readFileSync(join(process.cwd(), "src/components/TextField/TextField.module.css"), "utf-8")
    .replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of the first rule whose selector contains the given text. */
function declarationsFor(selectorPart: string): string {
    const escaped = selectorPart.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rule = new RegExp(`${escaped}[^{]*\\{([^}]*)\\}`).exec(css);
    if (!rule) throw new Error(`TextField.module.css has no rule for ${selectorPart}`);
    return rule[1];
}

describe("TextField autoResize", () => {
    it("marks the textarea and hands it its lowest number of lines", async () => {
        await render({ multiline: true, autoResize: true, rows: 2 });
        const textarea = getTextarea();
        expect(textarea.hasAttribute("data-auto-resize")).toBe(true);
        expect(textarea.style.getPropertyValue("--text-field-rows")).toBe("2");
        // The rows attribute stays: a browser that cannot size by content shows that many lines.
        expect(textarea.getAttribute("rows")).toBe("2");
        expect(textarea.hasAttribute("data-max-rows")).toBe(false);
    });

    it("hands the textarea its highest number of lines when one is given", async () => {
        await render({ multiline: true, autoResize: true, maxRows: 8 });
        const textarea = getTextarea();
        expect(textarea.hasAttribute("data-max-rows")).toBe(true);
        expect(textarea.style.getPropertyValue("--text-field-max-rows")).toBe("8");
        expect(textarea.style.getPropertyValue("--text-field-rows")).toBe("3");
    });

    it("keeps a plain multiline field as it was", async () => {
        await render({ multiline: true, rows: 4, maxRows: 8 });
        const textarea = getTextarea();
        expect(textarea.hasAttribute("data-auto-resize")).toBe(false);
        expect(textarea.hasAttribute("data-max-rows")).toBe(false);
        expect(textarea.getAttribute("rows")).toBe("4");
    });

    it("ignores autoResize on a single-line field", async () => {
        await render({ autoResize: true });
        const input = container.querySelector("input");
        expect(input).not.toBeNull();
        expect(input?.hasAttribute("data-auto-resize")).toBe(false);
    });

    it("keeps a style of the caller next to its own", async () => {
        await render({ multiline: true, autoResize: true, style: { minWidth: "10px" } });
        const textarea = getTextarea();
        expect(textarea.style.minWidth).toBe("10px");
        expect(textarea.style.getPropertyValue("--text-field-rows")).toBe("3");
    });
});

describe("TextField autoResize styles", () => {
    it("lets the browser size the textarea by its content, not lower than its rows", () => {
        const declarations = declarationsFor(".input[data-auto-resize]");
        expect(declarations).toMatch(/field-sizing:\s*content/);
        expect(declarations).toMatch(/min-height:\s*calc\(var\(--herp-text-body-line-height\) \* var\(--text-field-rows, 3\)\)/);
    });

    it("stops growing at the highest number of lines and scrolls from there", () => {
        const declarations = declarationsFor(".input[data-max-rows]");
        expect(declarations).toMatch(/max-height:\s*calc\(var\(--herp-text-body-line-height\) \* var\(--text-field-max-rows\)\)/);
        expect(declarations).toMatch(/overflow-y:\s*auto/);
    });

    it("takes the corner grip away only where the browser sizes by content", () => {
        const supports = /@supports \(field-sizing: content\)\s*\{([\s\S]*?\})\s*\}/.exec(css);
        expect(supports, "TextField.module.css has an @supports (field-sizing: content) block").not.toBeNull();
        expect((supports as RegExpExecArray)[1]).toMatch(/\.input\[data-auto-resize\][^{]*\{[^}]*resize:\s*none/);
    });
});
