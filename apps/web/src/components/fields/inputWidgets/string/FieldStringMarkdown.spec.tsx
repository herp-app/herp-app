import type { IField, IFieldString, IFieldWidget } from "herp-types";
import { FormValidationModes } from "herp-types";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "../../../../../test/util/test-utils";
import FieldStringMarkdown from "./FieldStringMarkdown";

/**
 * @file Spec of the markdown editor's pill button: it shows only where the form allows data input,
 * as the data input wrapper does for other widgets. In a plain form (a reply text) a pill would be
 * sent as it is, `{{context(…)}}` and all. And of the compact editor (the timeline's comment box): no
 * label, but always the full markdown editor with its toolbar. It never changes with the focus: a
 * box that collapsed on blur moved the "Post comment" button away under the click.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

type Props = Parameters<typeof FieldStringMarkdown>[0];

const FIELD_HID = "Field__string.6af5eb279732c00de3ed93d8";

const WIDGET: IFieldWidget = {
    _hid: "FieldWidget.6af5eb278215d9e54b14c75f",
    type: "fieldWidget",
    widgetType: "input",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    name: "markdownEditor",
    label: "Markdown",
    configuration: { _hid: "" },
};

/** The editor of a field `Text`, in a form that does or does not allow data input. */
function renderEditor(allowDataInput: boolean | undefined, configuration: Record<string, unknown> = {}): void {
    const field = {
        _hid: FIELD_HID,
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "text",
        label: "Text",
        fieldType: "string",
        optional: true,
    } as IField as IFieldString;
    const props = {
        _hid: FIELD_HID,
        id: FIELD_HID,
        field,
        value: "Hallo",
        initialValue: "Hallo",
        path: ["text"],
        schemaPath: ["text"],
        touched: false,
        changed: false,
        error: "",
        errorShow: false,
        edits: [],
        focus: [],
        excluded: false,
        onChange: () => undefined,
        onBlur: () => undefined,
        onFocus: () => undefined,
        widget: { ...WIDGET, configuration: { ...WIDGET.configuration, ...configuration } },
        formConfiguration: { mode: FormValidationModes.edit, ...(allowDataInput !== undefined ? { allowDataInput } : {}) },
    } as Props;
    render(<FieldStringMarkdown {...props} />);
}

describe("FieldStringMarkdown", () => {
    it("offers the pill button where the form allows data input", async () => {
        renderEditor(true);
        expect(await screen.findByLabelText("Insert data pill")).toBeTruthy();
    });

    it.each<[string, boolean | undefined]>([
        ["does not allow data input", false],
        ["says nothing about data input", undefined],
    ])("offers no pill button in a form that %s", async (_what, allowDataInput) => {
        renderEditor(allowDataInput);
        // The toolbar is there (its undo button), the pill button is not.
        expect(await screen.findByLabelText(/undo/i)).toBeTruthy();
        expect(screen.queryByLabelText("Insert data pill")).toBeNull();
    });

    it("shows its label above the editor", async () => {
        renderEditor(undefined);
        expect(await screen.findByLabelText(/undo/i)).toBeTruthy();
        expect(screen.getByText("Text")).toBeTruthy();
    });

    it("compact: no label, but the full editor with its toolbar, the same with and without the focus", async () => {
        renderEditor(undefined, { compact: true });
        expect(await screen.findByLabelText(/undo/i)).toBeTruthy();
        expect(screen.queryByText("Text")).toBeNull();
        // No style of the page hangs on the focus inside the editor's frame.
        const styles = Array.from(document.querySelectorAll("style")).map((style) => style.textContent ?? "").join("\n");
        expect(styles).toContain(".mdxeditor-toolbar");
        expect(styles).not.toMatch(/focus-within[^{]*\.mdxeditor-(toolbar|rich-text-editor)/);
    });
});
