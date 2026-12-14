import type { IField, IFieldsInputWidgetProps, ISchema, IValues } from "herp-types";
import type { FormActionRef } from "../../../../../components/forms/FormAction";
import { createRef } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "../../../../../../test/util/test-utils";
import { queryClient } from "../../../../../utils/queryClient";
import Form from "../../../../../components/forms/Form";
import ReferenceTargetsChooser from "./ReferenceTargetsChooser";

/**
 * @file Render spec of the `references` override of a referenceMultiple field in the field-edit
 * form: the stored content types seed the nested entity list, picking and removing entities
 * writes the converted `references` back into the field-edit form, an emptied list is a valid
 * "any entity" answer, and a stored type no entity stands for is kept.
 */

const { CONFIG } = vi.hoisted(() => ({
    CONFIG: {
        "/bundles": [{ _hid: "Bundle.aaa", type: "bundle", name: "crm", label: "CRM" }],
        "/entities": [
            { _hid: "Entity.c1", type: "entity", bundle: "Bundle.aaa", name: "customers", label: "Customers", fields: {} },
            { _hid: "Entity.o1", type: "entity", bundle: "Bundle.aaa", name: "orders", label: "Orders", fields: {} },
        ],
    } as Record<string, unknown>,
}));

vi.mock("../../../../../components/translation/Translation", () => {
    const apply = (input: string, replace?: Record<string, unknown>) => Object.entries(replace ?? {})
        .reduce((text, [key, value]) => text.split(key).join(String(value)), input);
    return {
        default: ({ children, replace }: { children: string; replace?: Record<string, unknown> }) => <>{apply(children, replace)}</>,
        // `t` fills placeholders like the real one (the list's "Add a $item$" uses it since 2026-12-07).
        t: (input: string, replace?: Record<string, unknown>) => apply(input, replace),
        useT: () => (input: string, replace?: Record<string, unknown>) => apply(input, replace),
    };
});

vi.mock("../../../../../utils/useConfiguration", () => ({
    default: (path?: string) => ({ data: path ? CONFIG[path] : undefined, isError: false }),
}));

// The entity picker of one list row: shows the row's value and picks "orders".
vi.mock("../../../../../components/fields/inputWidgets/reference/FieldReferenceDefault", () => ({
    default: (props: IFieldsInputWidgetProps<unknown>) => (
        <span data-testid="entity-row">
            <span data-testid="entity-value">{String(props.value ?? "")}</span>
            <button type="button" onClick={() => props.onChange("Entity.o1")}>pick orders</button>
        </span>
    ),
}));

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

function field(name: string, fieldType: string, hex: string, extra: Partial<IField> = {}): IField {
    return { _hid: `Field__${fieldType}.${hex}`, type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra };
}

// The `references` setting as the api describes it (`/fields/types`): a list of { type, path }.
const schema: ISchema = {
    label: field("label", "string", "6ad0000000000000000000a1"),
    references: field("references", "multiple", "6ad0000000000000000000a2", {
        items: field("items", "document", "6ad0000000000000000000a3", {
            fields: {
                type: field("type", "string", "6ad0000000000000000000a4"),
                path: field("path", "string", "6ad0000000000000000000a5"),
            },
        }),
    } as Partial<IField>),
};

afterEach(() => {
    queryClient.clear();
});

function renderFieldEdit(values: IValues) {
    const onChange = vi.fn<(values: IValues) => void>();
    render(
        <Form
            hid="fieldEdit"
            name="fieldEdit"
            schema={schema}
            values={values}
            onChange={onChange}
            actionRef={createRef<FormActionRef>()}
            publishContext={false}
            overrides={{ componentByPath: [[/^references$/, ReferenceTargetsChooser]] }}
        />,
    );
    const lastReferences = () => onChange.mock.calls[onChange.mock.calls.length - 1]?.[0].references;
    return { onChange, lastReferences };
}

describe("ReferenceTargetsChooser", () => {
    it("seeds the entity list from the stored content types and says that empty means any entity", async () => {
        renderFieldEdit({ _hid: "", label: "Link", references: [{ type: "Content__crm__customers" }] });

        await waitFor(() => expect(screen.getAllByTestId("entity-value").map((el) => el.textContent)).toEqual(["Entity.c1"]));
        expect(screen.getByText("Leave empty to allow a record of any entity. Pick entities to allow only their records.")).toBeTruthy();
    });

    it("writes a picked entity as its content type", async () => {
        const { lastReferences } = renderFieldEdit({ _hid: "", label: "Link", references: [{ type: "Content__crm__customers" }] });

        fireEvent.click(await screen.findByText("Add a Target entity"));
        const rows = await screen.findAllByTestId("entity-row");
        expect(rows).toHaveLength(2);
        fireEvent.click(within(rows[1]).getByText("pick orders"));

        await waitFor(() => expect(lastReferences()).toEqual([
            { type: "Content__crm__customers" },
            { type: "Content__crm__orders" },
        ]));
    });

    it("writes an empty list when the last entity is removed — any content entity", async () => {
        const { lastReferences } = renderFieldEdit({ _hid: "", label: "Link", references: [{ type: "Content__crm__customers" }] });

        fireEvent.click(await screen.findByLabelText("Remove"));

        await waitFor(() => expect(lastReferences()).toEqual([]));
    });

    it("starts empty for a field without references", async () => {
        renderFieldEdit({ _hid: "", label: "Link" });
        await waitFor(() => expect(screen.getByText("Add a Target entity")).toBeTruthy());
        expect(screen.queryAllByTestId("entity-row")).toHaveLength(0);
    });

    it("keeps a stored type no entity stands for and names it", async () => {
        const { lastReferences } = renderFieldEdit({
            _hid: "",
            label: "Link",
            references: [{ type: "Content__gone__things" }, { type: "Content__crm__customers" }],
        });

        expect(await screen.findByText("Also allowed, no matching entity found (kept as stored): Content__gone__things")).toBeTruthy();
        fireEvent.click(await screen.findByLabelText("Remove"));

        await waitFor(() => expect(lastReferences()).toEqual([{ type: "Content__gone__things" }]));
    });
});
