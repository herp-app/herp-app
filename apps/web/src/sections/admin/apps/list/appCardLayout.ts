import type { ISchema, LayoutField } from "herp-types";
import { getHid } from "../../../../utils/helper";

/**
 * @file The card layout of the apps list, built in code like the layout of the app page
 * (manage/appManageLayout.ts). It is not stored. The display engine resolves it like any other
 * layout.
 */

/** The hid of a field of the schema, or undefined when the schema has no such field. */
const fieldHid = (schema: ISchema, name: string): string | undefined =>
    getHid(schema[name]?._hid) || undefined;

/**
 * The layout of one app card. The title row holds the icon, the name, the update chip and the
 * health lamp. Below it come the description and a row with version and installed status.
 * The slots `icon`, `update` and `health` have no field. The apps list fills them with its own
 * components.
 */
export function buildAppCardLayout(schema: ISchema): LayoutField {
    const title = fieldHid(schema, "label");
    const description = fieldHid(schema, "description");
    const version = fieldHid(schema, "version");
    const installed = fieldHid(schema, "installed");

    const slots: Array<Record<string, unknown>> = [];
    // No field has a box on the card. The label is an h6 heading and the description plain
    // text, both without their field caption.
    if (title) slots.push({
        slotId: "title",
        element: { field: { fieldReference: title } },
        fieldDesign: "none",
        widget: { configuration: { displayLabel: "disable", variant: "h6" } },
    });
    if (description) slots.push({
        slotId: "description",
        element: { field: { fieldReference: description } },
        fieldDesign: "none",
        widget: { configuration: { displayLabel: "disable" } },
    });
    if (version) slots.push({ slotId: "version", element: { field: { fieldReference: version } }, fieldDesign: "none" });
    if (installed) slots.push({ slotId: "status", element: { field: { fieldReference: installed } }, fieldDesign: "none" });

    const layout = {
        _hid: "Layout.appCard",
        type: "layout",
        bundle: "system",
        name: "appCard",
        label: "App Card",
        root: {
            id: "root",
            layout: "stack",
            gap: "sm",
            elements: [
                {
                    region: {
                        id: "titleRow",
                        layout: "grid",
                        // The icon is a 40px avatar, so it gets the narrowest column.
                        columns: [{ span: 1 }, { span: 7 }, { span: 2 }, { span: 2 }],
                        gap: "sm",
                        elements: [
                            { slot: { id: "icon" } },
                            { slot: { id: "title" } },
                            { slot: { id: "update" } },
                            { slot: { id: "health" } },
                        ],
                    },
                },
                { slot: { id: "description" } },
                {
                    region: {
                        id: "meta",
                        layout: "grid",
                        columns: [{ span: 6 }, { span: 6 }],
                        gap: "sm",
                        elements: [
                            { slot: { id: "version" } },
                            { slot: { id: "status" } },
                        ],
                    },
                },
            ],
        },
    };

    return [{ layout, slots }] as unknown as LayoutField;
}
