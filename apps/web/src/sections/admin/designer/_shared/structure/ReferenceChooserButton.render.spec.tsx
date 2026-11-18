import type { IFieldsInputWidgetProps } from "herp-types";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import ReferenceChooserButton from "./ReferenceChooserButton";

/**
 * @file Render spec of the entity picker of a reference field in the field editor. The field
 * stores a content type (`Content__<bundle name>__<entity name>`), while an entity keeps its
 * bundle as a hid. So the picker looks the bundle name up in the bundle list: to find the entity
 * of the stored type, to show the type of each entity and to write the type of a picked entity.
 * A type with a bundle hid in it is never written.
 */

const BUNDLE_HID = "Bundle.6179165c20b32aa362bfba11";
const CRM_BUNDLE_HID = "Bundle.6179165c20b32aa362bfba12";
const UNKNOWN_BUNDLE_HID = "Bundle.6179165c20b32aa362bfba19";

const { CONFIG, VALUES } = vi.hoisted(() => ({
    CONFIG: {} as Record<string, unknown>,
    VALUES: {} as Record<string, unknown>,
}));

vi.mock("../../../../../utils/useConfiguration", () => ({
    default: (path?: string) => ({ data: path ? CONFIG[path] : undefined, isError: false }),
}));
vi.mock("../../../../../components/forms/formContext/FormContext", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../../../components/forms/formContext/FormContext")>()),
    useFormField: (path: string) => (path in VALUES ? { value: VALUES[path] } : undefined),
}));
// The filter builder below the picker is not under test.
vi.mock("../../../../../components/fields/inputWidgets/filter/FieldFilterChips", () => ({ default: () => null }));
vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

CONFIG["/bundles"] = [
    { _hid: CRM_BUNDLE_HID, type: "bundle", name: "crm", label: "CRM" },
    { _hid: BUNDLE_HID, type: "bundle", name: "ordermanagement", label: "Order management" },
];
CONFIG["/entities"] = [
    // The same entity name in two bundles: only the bundle tells them apart.
    { _hid: "Entity.6af000000000000000000501", type: "entity", bundle: CRM_BUNDLE_HID, name: "inquiry", label: "CRM inquiry", fields: {} },
    { _hid: "Entity.6af000000000000000000502", type: "entity", bundle: BUNDLE_HID, name: "inquiry", label: "Order inquiry", fields: {} },
    { _hid: "Entity.6af000000000000000000503", type: "entity", bundle: CRM_BUNDLE_HID, name: "customers", label: "Customers", fields: {} },
    // A populated bundle carries its name itself.
    { _hid: "Entity.6af000000000000000000504", type: "entity", bundle: { _hid: "Bundle.6179165c20b32aa362bfba13", name: "sales" }, name: "leads", label: "Leads", fields: {} },
    // Its bundle is not in the list, so it has no content type.
    { _hid: "Entity.6af000000000000000000505", type: "entity", bundle: UNKNOWN_BUNDLE_HID, name: "ghost", label: "Ghost", fields: {} },
];

function renderChooser(storedType: string) {
    VALUES["reference.type"] = storedType;
    VALUES["reference.filter"] = "";
    const onChange = vi.fn<(value: unknown, path?: string[]) => void>();
    const props = {
        value: undefined,
        field: { _hid: "", type: "field", fieldType: "document", bundle: "", name: "reference", label: "Reference" },
        path: ["reference"],
        onChange,
    } as unknown as IFieldsInputWidgetProps<unknown>;
    render(<ReferenceChooserButton {...props} />);
    return onChange;
}

/** Opens the entity list, if it is not open yet, and gives the option of this entity label. */
function option(label: string): HTMLElement {
    if (!screen.queryByRole("listbox")) fireEvent.mouseDown(screen.getByRole("combobox"));
    const listbox = screen.getByRole("listbox");
    const match = within(listbox).getAllByRole("option").find((element) => within(element).queryByText(label) !== null);
    if (!match) throw new Error(`no option ${label}`);
    return match;
}

describe("ReferenceChooserButton", () => {
    it("shows the entity of the stored content type, told apart by its bundle name", () => {
        renderChooser("Content__ordermanagement__inquiry");
        expect((screen.getByRole("combobox") as HTMLInputElement).value).toBe("Order inquiry");
    });

    it("shows the content type of each entity with its bundle name", () => {
        renderChooser("");
        expect(within(option("Order inquiry")).getByText("Content__ordermanagement__inquiry")).toBeTruthy();
        expect(within(option("CRM inquiry")).getByText("Content__crm__inquiry")).toBeTruthy();
        expect(within(option("Leads")).getByText("Content__sales__leads")).toBeTruthy();
    });

    it("writes the content type of a picked entity with its bundle name", () => {
        const onChange = renderChooser("");
        fireEvent.click(option("Customers"));
        expect(onChange).toHaveBeenCalledWith("Content__crm__customers", ["reference", "type"]);
    });

    it("never writes a content type with a bundle hid in it", () => {
        const onChange = renderChooser("");
        fireEvent.click(option("Ghost"));
        expect(onChange.mock.calls.map(([value]) => value)).not.toContain(`Content__${UNKNOWN_BUNDLE_HID}__ghost`);
        expect(onChange).not.toHaveBeenCalledWith(expect.stringContaining("Bundle."), ["reference", "type"]);
    });
});
