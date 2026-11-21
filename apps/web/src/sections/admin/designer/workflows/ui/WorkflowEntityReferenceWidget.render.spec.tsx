import type { IFieldReference, IFieldsInputWidgetProps } from "herp-types";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import WorkflowEntityReferenceWidget from "./WorkflowEntityReferenceWidget";

/**
 * @file Render spec of the entity picker of a workflow node. It reads the shared bundle list
 * (quietly, like every reader of it) and scopes the entity options to the bundle the sibling
 * `bundle` binding names: the name is turned into the bundle hid the entities carry.
 */

const { CONFIG, READS, VALUES } = vi.hoisted(() => ({
    CONFIG: {} as Record<string, unknown>,
    READS: [] as Array<{ path?: string; options?: { meta?: Record<string, unknown> } }>,
    VALUES: {} as Record<string, unknown>,
}));

vi.mock("../../../../../utils/useConfiguration", () => ({
    default: (path?: string, options?: { meta?: Record<string, unknown> }) => {
        READS.push({ path, options });
        return { data: path ? CONFIG[path] : undefined, isError: false };
    },
}));
vi.mock("../../../../../components/forms/formContext/FormContext", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../../../components/forms/formContext/FormContext")>()),
    useFormField: (path: string) => (path in VALUES ? { value: VALUES[path] } : undefined),
}));
// The standard reference widget shows the filter it gets.
vi.mock("../../../../../components/fields/inputWidgets/reference/FieldReferenceDefault", () => ({
    default: (props: { field: IFieldReference }) => <span data-testid="filter">{props.field.reference?.filter ?? ""}</span>,
}));

CONFIG["/bundles"] = { data: [
    { _hid: "Bundle.000000000000000000000001", type: "bundle", name: "sales", label: "Sales" },
    { _hid: "Bundle.000000000000000000000002", type: "bundle", name: "stock", label: "Stock" },
], length: 2 };

function renderWidget(bundle: string) {
    VALUES.bundle = bundle;
    READS.length = 0;
    const props = {
        value: "",
        field: { _hid: "", type: "field", fieldType: "reference", bundle: "", name: "entity", label: "Entity", reference: { type: "Entity" } },
        path: ["entity"],
        onChange: () => undefined,
    } as unknown as IFieldsInputWidgetProps<string>;
    render(<WorkflowEntityReferenceWidget {...props} />);
}

describe("WorkflowEntityReferenceWidget", () => {
    it("scopes the entities to the hid of the bundle the sibling binding names", () => {
        renderWidget("stock");
        expect(screen.getByTestId("filter").textContent).toBe(JSON.stringify({
            _hid: "",
            fields: { bundle: { $eq: "Bundle.000000000000000000000002" } },
        }));
    });

    it("lists every entity for a bundle name the list does not hold", () => {
        renderWidget("ghost");
        expect(screen.getByTestId("filter").textContent).toBe("");
    });

    it("reads the shared bundle list quietly", () => {
        renderWidget("stock");
        const bundleReads = READS.filter((read) => read.path === "/bundles");
        expect(bundleReads.length).toBeGreaterThan(0);
        for (const read of bundleReads) expect(read.options?.meta?.quietStatuses).toEqual([403]);
    });
});
