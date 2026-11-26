// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DatePicker } from "../DatePicker/DatePicker";
import { Select } from "../Select/Select";
import { TextField } from "../TextField/TextField";
import { FieldHighlight } from "./FieldHighlight";

/**
 * @file Specs of FieldHighlight: every kit field inside it (TextField, Select, DatePicker) carries the
 * accent key as `data-highlight` on its root, an unknown colour falls back to a palette key or none,
 * and a nested FieldHighlight without a colour clears it for the fields inside. Rendered with
 * react-dom into jsdom (no Testing Library).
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

async function render(element: React.ReactElement): Promise<void> {
    await React.act(async () => {
        root.render(element);
    });
}

/** The `data-highlight` values of the field roots (FieldHighlight renders no element of its own). */
function highlights(): Array<string | null> {
    return Array.from(container.children).map((element) => element.getAttribute("data-highlight"));
}

describe("FieldHighlight", () => {
    it("marks every kit field inside it with the accent key", async () => {
        await render(
            <FieldHighlight color="teal">
                <TextField label="Name" defaultValue="A" />
                <Select label="Unit" options={[{ value: "pc", label: "Piece" }]} value="pc" />
                <DatePicker label="Due" value={null} />
            </FieldHighlight>,
        );
        expect(highlights()).toEqual(["teal", "teal", "teal"]);
    });

    it("leaves fields outside it and fields inside a nested empty highlight unmarked", async () => {
        await render(
            <>
                <TextField label="Outside" defaultValue="" />
                <FieldHighlight color="deepPurple">
                    <TextField label="Inside" defaultValue="" />
                    <FieldHighlight>
                        <TextField label="Nested" defaultValue="" />
                    </FieldHighlight>
                </FieldHighlight>
            </>,
        );
        expect(highlights()).toEqual([null, "secondary", null]);
    });
});
