/**
 * @jest-environment jsdom
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { InputWidgetProps } from "herp-widget";
import { parseMountsText } from "../mounts/mountTree.js";
import type { IMountChild } from "../types.js";

/**
 * @file Specs of the folder editor as the settings form renders it, in jsdom with react-dom and `act`
 * (no Testing Library). herp-widget and herp-ui are the host's modules, so they are stood in for:
 * the kit by plain elements that keep the labels a spec looks for, the runtime by `useT` and a
 * `useConfiguration` that answers from a map. The widget is controlled: each spec renders it again
 * with the value it wrote. It shows the stored tree folded to its top level, opens and closes
 * folders one by one or all at once, marks a closed folder with a problem below it, opens the
 * folders above a chosen one and keeps them open across the views; it adds and edits folders, copies
 * a folder with what is below it and pastes it where its kind fits (the system clipboard gets its
 * JSON as well), picks
 * a field of the record above with its asset type, sorts the records of a folder, takes pasted JSON and refuses what is no JSON,
 * opens a broken text in the JSON view, and lists the problems of the tree.
 */

type Props = { children?: React.ReactNode; [key: string]: unknown };
interface IOption { value: string; label: string }

const configurations: Record<string, unknown> = {};

function translate(text: string, replace?: Record<string, string | number>): string {
    return Object.entries(replace ?? {}).reduce((result, [token, value]) => result.split(token).join(String(value)), text);
}

jest.unstable_mockModule("herp-widget", () => ({
    useT: () => translate,
    useConfiguration: (path?: string) => ({ data: path ? configurations[path] : undefined, isLoading: false }),
}));

jest.unstable_mockModule("herp-ui", () => ({
    Stack: ({ children }: Props) => <div>{children}</div>,
    Text: ({ children }: Props) => <span>{children}</span>,
    Icon: ({ name, label }: { name: string; label?: string }) => <i data-icon={name} aria-label={label} />,
    Alert: ({ children, severity }: Props & { severity?: string }) => <div role="alert" data-severity={severity}>{children}</div>,
    Button: ({ children, onClick, disabled }: Props & { onClick?: () => void; disabled?: boolean }) =>
        <button type="button" onClick={onClick} disabled={disabled}>{children}</button>,
    IconButton: ({ children, onClick, disabled, ...rest }: Props & { onClick?: (event: React.MouseEvent) => void; disabled?: boolean }) =>
        <button type="button" aria-label={String(rest["aria-label"])} onClick={onClick} disabled={disabled}>{children}</button>,
    TextField: ({ label, value, onValueChange, multiline }: { label?: string; value?: string; onValueChange?: (text: string) => void; multiline?: boolean }) =>
        multiline
            ? <textarea aria-label={label} value={value ?? ""} onChange={(event) => onValueChange?.(event.target.value)} />
            : <input aria-label={label} value={value ?? ""} onChange={(event) => onValueChange?.(event.target.value)} />,
    Select: ({ label, value, options, onValueChange }: { label?: string; value?: string | null; options: ReadonlyArray<IOption>; onValueChange?: (value: string | null) => void }) =>
        <select aria-label={label} value={value ?? ""} onChange={(event) => onValueChange?.(event.target.value || null)}>
            <option value="" />
            {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>,
    Autocomplete: ({ label, value, options, onChange, getOptionKey }: { label?: string; value?: IOption | null; options: ReadonlyArray<IOption>; onChange?: (value: IOption | null) => void; getOptionKey: (option: IOption) => string }) =>
        <select aria-label={label} value={value ? getOptionKey(value) : ""} onChange={(event) => onChange?.(options.find((option) => getOptionKey(option) === event.target.value) ?? null)}>
            <option value="" />
            {options.map((option) => <option key={getOptionKey(option)} value={getOptionKey(option)}>{option.label}</option>)}
        </select>,
    Checkbox: ({ label, checked, onCheckedChange }: { label?: string; checked?: boolean; onCheckedChange?: (checked: boolean) => void }) =>
        <input type="checkbox" aria-label={label} checked={!!checked} onChange={(event) => onCheckedChange?.(event.target.checked)} />,
    ToggleGroup: ({ options, value, onValueChange }: { options: ReadonlyArray<IOption>; value: string; onValueChange: (value: string) => void }) =>
        <div>{options.map((option) => <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onValueChange(option.value)}>{option.label}</button>)}</div>,
    Menu: ({ open, children }: Props & { open: boolean }) => (open ? <div role="menu">{children}</div> : null),
    MenuItem: ({ children, onClick }: Props & { onClick?: () => void }) => <button type="button" role="menuitem" onClick={onClick}>{children}</button>,
}));

const { default: MountTreeInput } = await import("./MountTreeInput.js");

let container: HTMLDivElement;
let root: Root;
let written: Array<string | null>;

beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    written = [];
    for (const key of Object.keys(configurations)) delete configurations[key];
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function render(value: string | null): void {
    const props = {
        value,
        path: ["mounts"],
        field: { _hid: "Field.41c3ac453c749dcd28e3c97c", fieldType: "string", name: "mounts", label: "Folders" },
        onChange: (next: unknown) => { written.push(next as string | null); },
    } as unknown as InputWidgetProps<string>;
    act(() => root.render(<MountTreeInput {...props} />));
}

/** Renders the widget again with the last value it wrote, as the form would. */
function rerenderWithWritten(): void {
    render(written[written.length - 1] ?? null);
}

const lastTree = (): Array<IMountChild> => parseMountsText(written[written.length - 1]).mounts as Array<IMountChild>;

function labelled<T extends Element>(label: string): T {
    const element = container.querySelector<T>(`[aria-label="${label}"]`);
    if (!element) throw new Error(`nothing labelled "${label}"`);
    return element;
}

function button(text: string): HTMLButtonElement {
    const found = Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent?.trim() === text);
    if (!found) throw new Error(`no button "${text}"`);
    return found;
}

function findText(text: string): HTMLElement | undefined {
    return Array.from(container.querySelectorAll<HTMLElement>("*")).find((candidate) => candidate.children.length === 0 && candidate.textContent === text);
}

function textElement(text: string): HTMLElement {
    const found = findText(text);
    if (!found) throw new Error(`no element with the text "${text}"`);
    return found;
}

function click(element: Element): void {
    act(() => { (element as HTMLElement).click(); });
}

function type(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")?.set;
    act(() => {
        setter?.call(element, value);
        element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
    });
}

const ORDERS: Array<IMountChild> = [
    { name: "orders", label: "Aufträge", entity: "crm__order", children: [{ asset: "documents", label: "Dateien" }] },
];

describe("MountTreeInput", () => {
    it("shows the stored folders folded to the top level, and opens and closes a folder with its arrow", () => {
        render(JSON.stringify(ORDERS));
        expect(textElement("Aufträge")).toBeTruthy();
        expect(findText("Dateien")).toBeUndefined();

        click(labelled("Expand"));
        expect(textElement("Dateien")).toBeTruthy();
        click(labelled("Collapse"));
        expect(findText("Dateien")).toBeUndefined();
        expect(written).toEqual([]);
    });

    it("opens and closes every folder at once", () => {
        render(JSON.stringify([{ name: "a", label: "A", children: [{ label: "B", children: [{ label: "C", entity: "crm__order" }] }] }]));
        click(button("Expand all"));
        expect(textElement("C")).toBeTruthy();
        click(button("Collapse all"));
        expect(findText("B")).toBeUndefined();
    });

    it("keeps the open folders when the view changes to JSON and back", () => {
        render(JSON.stringify(ORDERS));
        click(labelled("Expand"));
        click(button("JSON"));
        click(button("Tree"));
        expect(textElement("Dateien")).toBeTruthy();
    });

    it("opens a folder when something is added below it", () => {
        render(JSON.stringify(ORDERS));
        click(textElement("Aufträge"));
        click(labelled("Add below"));
        click(button("Files of a field"));
        rerenderWithWritten();
        expect(textElement("Dateien")).toBeTruthy();
        expect(lastTree()[0].children).toEqual([{ asset: "documents", label: "Dateien" }, { asset: "" }]);
    });

    it("copies a folder with what is below it and pastes it below another folder", () => {
        render(JSON.stringify([...ORDERS, { name: "customers", label: "Kunden", entity: "crm__customer" }]));
        click(labelled("Expand"));
        click(textElement("Dateien"));
        click(labelled("Copy"));
        click(textElement("Kunden"));
        click(labelled("Paste below"));
        expect(lastTree()[1].children).toEqual([{ asset: "documents", label: "Dateien" }]);
        expect(lastTree()[0]).toEqual(ORDERS[0]);
        rerenderWithWritten();
        expect(Array.from(container.querySelectorAll("*")).filter((element) => element.children.length === 0 && element.textContent === "Dateien")).toHaveLength(2);
    });

    it("pastes a copied folder at the top, its subfolders included", () => {
        render(JSON.stringify(ORDERS));
        click(textElement("Aufträge"));
        click(labelled("Copy"));
        click(button("Paste"));
        expect(lastTree()).toEqual([ORDERS[0], ORDERS[0]]);
    });

    it("offers to paste only where the kind of the copied folder fits", () => {
        render(JSON.stringify(ORDERS));
        expect(findText("Paste")).toBeUndefined();
        click(labelled("Expand"));
        click(textElement("Dateien"));
        click(labelled("Copy"));
        expect(findText("Paste")).toBeUndefined();
        expect(container.querySelector("[aria-label=\"Paste below\"]")).toBeNull();
        click(textElement("Aufträge"));
        expect(labelled("Paste below")).toBeTruthy();
    });

    it("keeps the copy when the view changes to JSON and back", () => {
        render(JSON.stringify(ORDERS));
        click(textElement("Aufträge"));
        click(labelled("Copy"));
        click(button("JSON"));
        click(button("Tree"));
        click(button("Paste"));
        expect(lastTree()).toHaveLength(2);
    });

    it("puts the JSON of the copied folder on the system clipboard as well", () => {
        const writeText = jest.fn(async (_text: string) => undefined);
        Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
        try {
            render(JSON.stringify(ORDERS));
            click(textElement("Aufträge"));
            click(labelled("Copy"));
            expect(writeText).toHaveBeenCalledWith(JSON.stringify(ORDERS[0], null, 2));
        } finally {
            Reflect.deleteProperty(navigator, "clipboard");
        }
    });

    it("adds a folder at the top and writes the tree as JSON", () => {
        render(JSON.stringify(ORDERS));
        click(button("Add folder"));
        click(button("Folder"));
        expect(lastTree()).toEqual([...ORDERS, { name: "", label: "" }]);
        expect(written[0]).toBe(JSON.stringify(lastTree(), null, 2));
    });

    it("edits the label of the chosen folder", () => {
        render(JSON.stringify(ORDERS));
        click(labelled("Expand"));
        click(textElement("Dateien"));
        type(labelled<HTMLInputElement>("Folder name"), "Druckdaten");
        expect(lastTree()[0].children).toEqual([{ asset: "documents", label: "Druckdaten" }]);
    });

    it("offers the asset fields of the record above and takes the asset type of the field", () => {
        configurations["/entities/crm/order"] = {
            fields: {
                orderNo: { fieldType: "string", label: "Order no" },
                logo: { fieldType: "asset", label: "Logo", assetType: "AssetType.6b0000000000000000000001" },
            },
        };
        render(JSON.stringify([{ name: "orders", label: "Aufträge", entity: "crm__order", children: [{ asset: "" }] }]));
        click(labelled("Expand"));
        click(textElement("Files of a field"));
        const field = labelled<HTMLSelectElement>("Field");
        expect(Array.from(field.options).map((option) => option.value)).toEqual(["", "logo"]);
        type(field, "logo");
        expect(lastTree()[0].children).toEqual([{ asset: "logo", multiple: false, assetType: "AssetType.6b0000000000000000000001" }]);
    });

    it("sorts the records of a folder by a field of its entity or by when they changed", () => {
        configurations["/entities/crm/order"] = {
            fields: {
                orderNo: { fieldType: "string", label: "Order no" },
                logo: { fieldType: "asset", label: "Logo" },
            },
        };
        render(JSON.stringify(ORDERS));
        click(textElement("Aufträge"));
        const sortBy = labelled<HTMLSelectElement>("Sort by");
        expect(Array.from(sortBy.options).map((option) => option.value)).toEqual(["", "updatedAt", "createdAt", "orderNo"]);
        expect(container.querySelector("[aria-label=\"Order\"]")).toBeNull();

        type(sortBy, "orderNo");
        expect(lastTree()[0].sort).toEqual({ orderNo: 1 });

        rerenderWithWritten();
        type(labelled<HTMLSelectElement>("Order"), "desc");
        expect(lastTree()[0].sort).toEqual({ orderNo: -1 });

        rerenderWithWritten();
        type(labelled<HTMLSelectElement>("Sort by"), "");
        expect(lastTree()[0]).not.toHaveProperty("sort");
    });

    it("leaves a sort by several fields to the JSON view", () => {
        render(JSON.stringify([{ ...ORDERS[0], sort: { orderDate: -1, orderNo: 1 } }]));
        click(textElement("Aufträge"));
        expect(container.querySelector("[aria-label=\"Sort by\"]")).toBeNull();
        expect(findText("Sorted by orderDate, orderNo. Edit as JSON to change it.")).toBeDefined();
    });

    it("takes pasted JSON in the JSON view", () => {
        render(JSON.stringify(ORDERS));
        click(button("JSON"));
        const pasted = { name: "products", label: "Produkte", entity: "crm__product" };
        type(labelled<HTMLTextAreaElement>("Folders as JSON"), JSON.stringify([...ORDERS, pasted]));
        click(button("Apply"));
        expect(lastTree()).toEqual([...ORDERS, pasted]);
    });

    it("refuses pasted text that is no JSON and says why", () => {
        render(JSON.stringify(ORDERS));
        click(button("JSON"));
        type(labelled<HTMLTextAreaElement>("Folders as JSON"), "[{\"name\": ");
        click(button("Apply"));
        expect(written).toEqual([]);
        expect(container.querySelector("[role=alert]")?.textContent).toContain("The text is no valid JSON");
    });

    it("refuses pasted JSON with a malformed folder", () => {
        render(JSON.stringify(ORDERS));
        click(button("JSON"));
        type(labelled<HTMLTextAreaElement>("Folders as JSON"), JSON.stringify([{ name: "a", entity: "crm__order", recordlabel: "x" }]));
        click(button("Apply"));
        expect(written).toEqual([]);
        expect(container.textContent).toContain("\"recordlabel\" is not a setting of a folder");
    });

    it("opens a stored text it cannot show as a tree in the JSON view", () => {
        render("[{");
        expect(labelled<HTMLTextAreaElement>("Folders as JSON").value).toBe("[{");
    });

    it("lists the problems of the tree and leads to the folder, opening the folders above it", () => {
        render(JSON.stringify([{ name: "orders", label: "Aufträge", entity: "crm__order", children: [{ reference: "" }] }]));
        expect(labelled("A folder below has a problem")).toBeTruthy();
        expect(findText("Referenced records")).toBeUndefined();

        click(button("Aufträge › Folder: Choose a field"));
        expect(labelled<HTMLSelectElement>("Field")).toBeTruthy();
        expect(textElement("Referenced records")).toBeTruthy();
    });

    it("writes no value for an empty tree", () => {
        render(JSON.stringify([{ name: "only", label: "Only", entity: "crm__order" }]));
        click(textElement("Only"));
        click(labelled("Remove"));
        expect(written).toEqual([null]);
        rerenderWithWritten();
        expect(button("Add folder")).toBeTruthy();
    });
});
