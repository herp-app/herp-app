import type { IFieldDocument } from "../../fields/fields/FieldDocument.js";

/**
 * @file The block settings every view type carries (filter, sorting, pagination, bulk operations),
 * plus the table's own header switch.
 */

/**
 * Type-agnostic block settings schema reused by every viewType variant
 * (`table`, `kanban`, `cardList`, `listDetail`). Boolean
 * flags the runtime view shell honours — see `IViewBlockSettings` in
 * herp-types for the full contract.
 *
 * Optional + every nested field optional so existing ymls without the
 * `settings` block round-trip cleanly.
 */
export const viewBlockSettingsField: IFieldDocument = {
    type: "field",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    fieldType: "document",
    name: "settings",
    label: "Block Settings",
    optional: true,
    fields: {
        disableFilter: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "disableFilter",
            label: "Disable filter bar",
            optional: true,
        },
        disableSorting: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "disableSorting",
            label: "Disable column sorting",
            optional: true,
        },
        disablePagination: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "disablePagination",
            label: "Disable pagination",
            optional: true,
        },
        disableBulkOperations: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "disableBulkOperations",
            label: "Disable bulk operations",
            optional: true,
        },
    },
};

/**
 * Table-specific block settings: the shared flags plus `hideHeader` (a header
 * row only exists in tables, so it must not appear on kanban/other variants).
 */
export const viewTableSettingsField: IFieldDocument = {
    ...viewBlockSettingsField,
    fields: {
        ...(viewBlockSettingsField.fields ?? {}),
        hideHeader: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "hideHeader",
            label: "Hide header",
            optional: true,
        },
    },
};
