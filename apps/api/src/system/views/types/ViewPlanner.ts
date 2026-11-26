import type { IViewPlanner as IViewPlannerBase, Hid } from "herp-types";
import type { IFieldDocument } from "../../fields/fields/FieldDocument.js";
import type { IFieldReferenceMultiple } from "../../fields/fields/FieldReferenceMultiple.js";
import type { OverrideKeys } from "../../utils/TypescriptHelpers.js";
import { PLANNER_MAX_WEEKS } from "herp-types";
import { viewBlockSettingsField } from "./viewBlockSettings.js";

/**
 * @file The planner view type: records are dragged onto days, in a rank order inside the day,
 * with a sum per day against a limit for every capacity. A record without a day is in the backlog.
 * Field references keep their typed hid (Field__dateOnly.<hex>). A reference to the type "Field"
 * would rewrite it to Field.<hex>, so every field reference names the field types it takes. They
 * are all referenceMultiple, so a hid of another type is refused and never rewritten.
 */

/** A date field the planner can use for the day. */
type DateFieldHid = Hid<"Field__dateOnly"> | Hid<"Field__date">;

/** The limit of a capacity as the api stores it. */
export type IViewPlannerLimit =
    | { value: number; fromEntity?: never }
    | {
        fromEntity: {
            entity: Hid<"Entity">;
            dateField: DateFieldHid;
            valueField: Hid<"Field__number">;
            filter?: string;
        };
        value?: never;
    };

export interface IViewPlanner extends OverrideKeys<IViewPlannerBase, {
    dateField: DateFieldHid;
    rankField: Hid<"Field__number">;
    pinField?: Hid<"Field__boolean">;
    groupField?: Hid<"Field__string"> | Hid<"Field__enumeration"> | Hid<"Field__reference">;
    cardDisplay: Hid<"Display">;
    capacities?: Array<{
        key: string;
        label: string;
        sumField: Hid<"Field__number">;
        limit?: IViewPlannerLimit;
    }>;
    itemActions?: Array<Hid<"Menu">>;
    editForm?: Hid<"Form">;
}> {}

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * A reference to a field of one of the given types, also of only one type. It stores one hid, like a
 * single reference. A single reference is not used: it rewrites a hid of another type to its own
 * type (Field__string.<hex> becomes Field__number.<hex>). This one refuses it.
 */
function fieldOfTypes(name: string, label: string, fieldTypes: string[], options: { optional?: boolean; description?: string } = {}): IFieldReferenceMultiple {
    return {
        type: "field",
        bundle: BUNDLE,
        fieldType: "referenceMultiple",
        name,
        label,
        ...options,
        references: fieldTypes.map((fieldType) => ({ type: `Field__${fieldType}` })),
    };
}

const DATE_FIELD_TYPES = ["dateOnly", "date"];

/** The limit of a capacity: a block with one kind, a fixed value or records of another entity. */
const limitField: IFieldDocument["fields"][string] = {
    type: "field",
    bundle: BUNDLE,
    fieldType: "block",
    name: "limit",
    label: "Limit",
    description: "Without a limit the day shows only the sum",
    optional: true,
    fields: {
        value: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "number",
            name: "value",
            label: "Fixed limit",
            description: "The same limit on every day",
        },
        fromEntity: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "fromEntity",
            label: "Limit from records",
            description: "Records of another entity give the limit of their day. Several records on one day are summed",
            fields: {
                entity: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "reference",
                    name: "entity",
                    label: "Entity",
                    reference: { type: "Entity" },
                },
                dateField: fieldOfTypes("dateField", "Day field", DATE_FIELD_TYPES),
                valueField: fieldOfTypes("valueField", "Limit field", ["number"]),
                // The filter is built against the limit entity next to it, like a timeline source.
                filter: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "filter",
                    name: "filter",
                    label: "Filter",
                    optional: true,
                    filterSchema: "{{context(formValues:./entity)}}",
                    allowDataInput: true,
                },
            },
        },
    },
};

const plannerSchema: IFieldDocument = {
    type: "field",
    bundle: BUNDLE,
    fieldType: "document",
    name: "planner",
    label: "Planner",
    fields: {
        dateField: fieldOfTypes("dateField", "Day field", DATE_FIELD_TYPES, {
            description: "An optional dateOnly (recommended) or date field. A record without a day is in the backlog",
        }),
        rankField: fieldOfTypes("rankField", "Rank field", ["number"], {
            description: "A number field without unique that stores the order inside a day",
        }),
        pinField: fieldOfTypes("pinField", "Pin field", ["boolean"], {
            optional: true,
            description: "A manual drop sets it to true",
        }),
        groupField: fieldOfTypes("groupField", "Group field", ["string", "enumeration", "reference"], {
            optional: true,
            description: "Cards of a day with the same value are shown as a group",
        }),
        cardDisplay: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "reference",
            name: "cardDisplay",
            label: "Display for Card",
            description: "The display layout to render inside the Cards content",
            reference: { type: "Display" },
        },
        capacities: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "multiple",
            name: "capacities",
            label: "Capacities",
            description: "Every capacity shows a bar per day with its sum against its limit",
            optional: true,
            items: {
                type: "field",
                bundle: BUNDLE,
                fieldType: "document",
                name: "capacity",
                label: "Capacity",
                fields: {
                    key: { type: "field", bundle: BUNDLE, fieldType: "string", name: "key", label: "Key" },
                    label: { type: "field", bundle: BUNDLE, fieldType: "string", name: "label", label: "Label" },
                    sumField: fieldOfTypes("sumField", "Sum field", ["number"], {
                        description: "This number field is summed for every day",
                    }),
                    limit: limitField,
                },
            },
        },
        range: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "range",
            label: "Days",
            optional: true,
            fields: {
                weeks: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "number",
                    name: "weeks",
                    label: "Weeks",
                    description: "4 weeks when empty",
                    optional: true,
                    options: { min: 1, max: PLANNER_MAX_WEEKS },
                },
                hideWeekends: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "boolean",
                    name: "hideWeekends",
                    label: "Hide weekends",
                    optional: true,
                },
                firstDayOfWeek: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "number",
                    name: "firstDayOfWeek",
                    label: "First day of the week",
                    description: "1 is Monday and 7 is Sunday. Monday when empty",
                    optional: true,
                    options: { min: 1, max: 7 },
                },
            },
        },
        backlog: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "backlog",
            label: "Backlog",
            optional: true,
            fields: {
                enabled: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "boolean",
                    name: "enabled",
                    label: "Show backlog",
                    description: "The backlog is shown unless this is off",
                    optional: true,
                },
                sort: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "string",
                    name: "sort",
                    label: "Sort",
                    description: "JSON sort of the backlog, e.g. {\"dueDate\":1}. Sorted by the rank when empty",
                    optional: true,
                },
            },
        },
        itemActions: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "multiple",
            name: "actions",
            label: "Actions",
            description: "Actions for each card",
            optional: true,
            items: {
                type: "field",
                bundle: BUNDLE,
                fieldType: "reference",
                name: "action",
                label: "Action",
                reference: { type: "Menu" },
            },
        },
        editForm: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "reference",
            name: "form",
            label: "Form",
            description: "The form that edits a card in the sidebar rail",
            reference: { type: "Form" },
            optional: true,
        },
        settings: viewBlockSettingsField,
    },
};

export { plannerSchema };
