// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TextField, type TextFieldProps } from "./TextField";

/**
 * @file Specs of the herp-ui TextField's validity contract: only `error` marks the field invalid.
 * Base UI's own native constraint validation (the commit on Enter, the revalidation on a value
 * change) must never set `data-invalid` on the root or `aria-invalid` on the input by itself.
 * Rendered with react-dom into jsdom (opted in above; herp-ui has no Testing Library).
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

/** (Re-)renders the field into the same root, so a second call is a rerender with new props. */
async function render(props: TextFieldProps): Promise<void> {
    await React.act(async () => {
        root.render(<TextField label="Name" {...props} />);
    });
}

function getInput(): HTMLInputElement {
    const input = container.querySelector("input");
    if (!input) {
        throw new Error("TextField rendered no <input>");
    }
    return input;
}

function getFieldRoot(): HTMLElement {
    const fieldRoot = container.firstElementChild;
    if (!(fieldRoot instanceof HTMLElement)) {
        throw new Error("TextField rendered no root element");
    }
    return fieldRoot;
}

async function pressEnter(): Promise<void> {
    await React.act(async () => {
        getInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
}

function expectValid(): void {
    expect(getInput().hasAttribute("aria-invalid")).toBe(false);
    expect(getFieldRoot().hasAttribute("data-invalid")).toBe(false);
}

function expectInvalid(): void {
    expect(getInput().getAttribute("aria-invalid")).toBe("true");
    expect(getFieldRoot().hasAttribute("data-invalid")).toBe(true);
}

describe("TextField validity", () => {
    it("is invalid exactly while `error` is set", async () => {
        await render({ value: "x", error: true, helperText: "Something is wrong" });
        expectInvalid();

        await render({ value: "x", error: false, helperText: "Something is wrong" });
        expectValid();
    });

    it("stays valid when Enter is pressed in a required field the user emptied", async () => {
        await render({ required: true, value: "x" });
        await render({ required: true, value: "" });
        await pressEnter();

        expect(getInput().required).toBe(true);
        expectValid();
    });

    it("stays valid when Enter is pressed on a value with a native type mismatch", async () => {
        await render({ type: "email", value: "x" });
        await render({ type: "email", value: "not-an-email" });
        await pressEnter();

        expectValid();
    });

    it("does not keep a native `valueMissing` once `error` clears", async () => {
        // Emptied while `error` is set: Base UI revalidates on that change.
        await render({ required: true, value: "x", error: true });
        await render({ required: true, value: "", error: true });
        expectInvalid();

        await render({ required: true, value: "", error: false });
        expectValid();
    });

    it("still hands Enter to the caller's onKeyDown", async () => {
        const onKeyDown = vi.fn<(event: React.KeyboardEvent<HTMLInputElement>) => void>();
        await render({ value: "", onKeyDown });
        await pressEnter();

        expect(onKeyDown).toHaveBeenCalledTimes(1);
        expect(onKeyDown.mock.calls[0]?.[0].key).toBe("Enter");
    });
});
