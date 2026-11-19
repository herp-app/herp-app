import type { IField } from "herp-types";
import { render, waitFor } from "../../../../test/util/test-utils";
import DataInput from "./DataInput";

/**
 * @file Render specs of the data input: it takes no input while disabled, and its editor has an
 * accessible name, from its label or, while the label is hidden, from `ariaLabel`.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const field: IField = {
    _hid: "Field__string.6526b7e0f1c2a3b4c5d6e7f8",
    type: "field",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    fieldType: "string",
    label: "Title",
    name: "title",
};

function editorOf(container: HTMLElement): HTMLElement {
    const editor = container.querySelector<HTMLElement>("[contenteditable]");
    if (!editor) throw new Error("no editor rendered");
    return editor;
}

describe("DataInput", () => {
    it("takes no input while the field is disabled, and does again once it is enabled", async () => {
        const { container, rerender } = render(<DataInput label="Title" value="Hello" acceptData={field} onChange={() => undefined} disabled />);
        await waitFor(() => expect(editorOf(container).getAttribute("contenteditable")).toBe("false"));

        rerender(<DataInput label="Title" value="Hello" acceptData={field} onChange={() => undefined} disabled={false} />);
        await waitFor(() => expect(editorOf(container).getAttribute("contenteditable")).toBe("true"));
    });

    // A contenteditable is no labelable element, so a <label htmlFor> never names it.
    it("names its editor by its label, or by the given name while the label is hidden", async () => {
        const { container, rerender } = render(<DataInput label="Title" value="" acceptData={field} onChange={() => undefined} />);
        await waitFor(() => expect(editorOf(container).getAttribute("aria-label")).toBe("Title"));

        // Hidden label (a left label row labels the field): the name comes from `ariaLabel`.
        rerender(<DataInput label="" ariaLabel="Title" value="" acceptData={field} onChange={() => undefined} />);
        await waitFor(() => expect(editorOf(container).getAttribute("aria-label")).toBe("Title"));
    });
});
