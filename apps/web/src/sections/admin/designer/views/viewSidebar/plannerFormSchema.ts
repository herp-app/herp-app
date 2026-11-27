import type { ISchema } from "herp-types";
import { PLANNER_MAX_WEEKS } from "herp-types";
import { editorFieldBuilders, entityFieldFilter, VIEW_ENTITY_FILTER, WEEKDAY_ITEMS } from "./viewEditorSchema";

/**
 * @file The hard coded form schema of the planner editor in the view designer. The form edits
 * viewType.planner. Its values hold the hid of the view entity under `entity`, and the reference
 * fields filter their options with that hid. A field picker offers only the fields of that entity
 * with the right types, and the rank picker leaves out unique fields. The context resolver follows
 * the entity hid to its fields (E23 D2). The card display and the edit form are filtered by the
 * entity (D3). The limit filter is built against
 * the limit entity next to it, like a timeline source. The schema does not change with the entity,
 * so the form never seeds again when the entity loads. The builders and filters it shares with the
 * calendar editor are in viewEditorSchema.ts.
 */

const { field, fieldReference } = editorFieldBuilders("plannerSettings");

/** The field types the planner can use for its day. */
export const PLANNER_DATE_FIELD_TYPES = ["dateOnly", "date"];
/** The field types the planner can group the cards of a day by. */
export const PLANNER_GROUP_FIELD_TYPES = ["string", "enumeration", "reference"];

/** The value of the sort direction of the backlog. */
export type PlannerSortDirection = "asc" | "desc";

/** The fields of a limit that comes from records of another entity. */
const fromEntityFields: ISchema = {
    entity: field("capacities.limit.fromEntity.entity", "entity", "reference", "Entity", {
        optional: false,
        description: "The entity whose records give the limit",
        reference: { type: "Entity" },
    }),
    dateField: fieldReference(
        "capacities.limit.fromEntity.dateField", "dateField", "Day field", "Field__dateOnly",
        entityFieldFilter("./../entity", PLANNER_DATE_FIELD_TYPES),
        { optional: false, description: "The day of a limit record" },
    ),
    valueField: fieldReference(
        "capacities.limit.fromEntity.valueField", "valueField", "Limit field", "Field__number",
        entityFieldFilter("./../entity", ["number"]),
        { optional: false, description: "The number of a limit record" },
    ),
    // The filter is built against the entity next to it, like a timeline source.
    filter: field("capacities.limit.fromEntity.filter", "filter", "filter", "Filter", {
        description: "Only these records give the limit",
        filterSchema: "{{context(formValues:./entity)}}",
        allowDataInput: true,
    }),
};

/** The limit of a capacity: a fixed number or records of another entity. */
const limitField = field("capacities.limit", "limit", "block", "Limit", {
    description: "Without a limit the day shows only the sum",
    fields: {
        value: field("capacities.limit.value", "value", "number", "Fixed limit", {
            optional: false,
            description: "The same limit on every day",
        }),
        fromEntity: field("capacities.limit.fromEntity", "fromEntity", "document", "Limit from records", {
            optional: false,
            description: "Records of another entity give the limit of their day. Several records on one day are summed",
            fields: fromEntityFields,
        }),
    },
});

const SORT_DIRECTIONS: Record<PlannerSortDirection, string> = {
    asc: "Ascending",
    desc: "Descending",
};

export const PLANNER_FORM_SCHEMA: ISchema = {
    entity: field("entity", "entity", "reference", "Entity", {
        description: "The entity of the view. The fields below are fields of it",
        reference: { type: "Entity" },
        options: { disabled: true },
    }),
    dateField: fieldReference("dateField", "dateField", "Day field", "Field__dateOnly",
        entityFieldFilter("/entity", PLANNER_DATE_FIELD_TYPES, { optional: true }), {
            optional: false,
            description: "An optional dateOnly (recommended) or date field. A record without a day is in the backlog",
        }),
    // A unique number field (a kanban weight) is left out. The renumber writes one after another would hit existing values and fail.
    rankField: fieldReference("rankField", "rankField", "Rank field", "Field__number",
        entityFieldFilter("/entity", ["number"], { unique: { $ne: true } }), {
            optional: false,
            description: "A number field without unique that stores the order inside a day",
        }),
    pinField: fieldReference("pinField", "pinField", "Pin field", "Field__boolean",
        entityFieldFilter("/entity", ["boolean"]), {
            description: "A manual drop sets it to true",
        }),
    groupField: fieldReference("groupField", "groupField", "Group field", "Field__string",
        entityFieldFilter("/entity", PLANNER_GROUP_FIELD_TYPES), {
            description: "Cards of a day with the same value are shown as a group",
        }),
    cardDisplay: field("cardDisplay", "cardDisplay", "reference", "Card display", {
        optional: false,
        description: "The display that draws a card",
        reference: { type: "Display", filter: VIEW_ENTITY_FILTER },
    }),
    editForm: field("editForm", "editForm", "reference", "Edit form", {
        description: "The form that edits a card in the sidebar rail",
        reference: { type: "Form", filter: VIEW_ENTITY_FILTER },
    }),
    capacities: field("capacities", "capacities", "multiple", "Capacities", {
        description: "Every capacity shows a bar per day with its sum against its limit",
        items: field("capacities.item", "capacity", "document", "Capacity", {
            fields: {
                key: field("capacities.key", "key", "string", "Key", {
                    optional: false,
                    description: "A short name that stays the same, for example people",
                }),
                label: field("capacities.label", "label", "string", "Label", { optional: false }),
                sumField: fieldReference("capacities.sumField", "sumField", "Sum field", "Field__number",
                    entityFieldFilter("/entity", ["number"]), {
                        optional: false,
                        description: "This number field is summed for every day",
                    }),
                limit: limitField,
            },
        }),
    }),
    range: field("range", "range", "document", "Days", {
        fields: {
            weeks: field("range.weeks", "weeks", "number", "Weeks", {
                description: "4 weeks when empty",
                options: { min: 1, max: PLANNER_MAX_WEEKS },
            }),
            hideWeekends: field("range.hideWeekends", "hideWeekends", "boolean", "Hide weekends"),
            firstDayOfWeek: field("range.firstDayOfWeek", "firstDayOfWeek", "enumeration", "First day of the week", {
                description: "Monday when empty",
                items: WEEKDAY_ITEMS,
            }),
        },
    }),
    backlog: field("backlog", "backlog", "document", "Backlog", {
        fields: {
            enabled: field("backlog.enabled", "enabled", "boolean", "Show backlog"),
            sortField: fieldReference("backlog.sortField", "sortField", "Sort field", "Field",
                entityFieldFilter("/entity", ["string", "number", "date", "dateOnly", "enumeration", "boolean"]), {
                    description: "The backlog is sorted by the rank when empty",
                }),
            sortDirection: field("backlog.sortDirection", "sortDirection", "enumeration", "Direction", {
                items: SORT_DIRECTIONS,
            }),
        },
    }),
};
