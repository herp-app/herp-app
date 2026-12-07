import type { IFieldBlock } from "../fields/fields/FieldBlock.js";
import type { IFieldBoolean } from "../fields/fields/FieldBoolean.js";
import type { IFieldDocument } from "../fields/fields/FieldDocument.js";
import type { IFieldEnumeration } from "../fields/fields/FieldEnumeration.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type { IFieldReference } from "../fields/fields/FieldReference.js";
import type { IFieldReferenceMultiple } from "../fields/fields/FieldReferenceMultiple.js";
import type { IFieldString } from "../fields/fields/FieldString.js";
import { fieldTypeOf } from "herp-types";

/**
 * @file The shared schema factory for the slot element of layouts, used by layouts and the document
 * widget types. Its field reference takes every field type, so any field can be placed in a form or a
 * display.
 */

/**
 * The set of `Field__*` polymorphic targets accepted by the `field` variant's
 * `fieldReference`. Mirrors the field implementations exported from
 * `fields/fields/index.ts`.
 *
 * Inlined deliberately: this module is imported at module-init time by
 * `DisplayDocumentDefault` / `InputDocumentDefault` (their widget configs are
 * top-level consts), and importing the runtime `fields` array creates a
 * circular dependency through the Field*.ts class chain that leaves the array
 * `undefined` when `buildSlotElementField()` runs. Hardcoding sidesteps the
 * bootstrap ordering entirely. If a new field type is added, append it here.
 * slotElementSchema.spec.ts checks that it lists every registered field type.
 */
export const FIELD_TYPES = [
    "boolean", "string", "document", "multiple", "schema", "date", "number",
    "block", "enumeration", "password", "secret", "serial", "hid", "reference",
    "referenceBackwards", "referenceMultiple", "keyValue", "unknown", "filter",
    "asset", "dynamicDocumentSchema", "dynamicDocumentValues", "vocabulary",
    "measure", "percentage", "dateOnly", "phone", "dateRange",
] as const;

/**
 * Shared schema factory for `ILayoutSlotElement` — the Block-shape discriminated
 * union (`field` / `embeddedLayout` / `text` / `display` / `view` / `timeline` / `badge` / `message` /
 * `versions` / `usages` / `workflowActions` / `fieldset`, a card that holds the placements naming it as
 * their `parent` / `tabs`, tabs that hold them per tab).
 *
 * Three call sites need the same shape:
 *   1. LayoutSystemConfigurations — the top-level `layouts[].slots[].element`
 *      consumed by Form / Display documents.
 *   2. InputDocumentDefault — widget configuration for FieldDocument inputs
 *      that carry a nested layout (`configuration.layout.slots[].element`).
 *   3. DisplayDocumentDefault — same as (2) for display widgets.
 *
 * Co-locating the definition prevents the three from drifting and ensures any
 * future variant addition (text/display/view enrichments) lands everywhere at
 * once. Each call site passes an explicit `_hid` so re-running the schema build
 * stays deterministic across restarts.
 */
const B = "Bundle.60225c7f7b6d3248e45a5f00";

const wrapperField = {
    type: "field" as const, fieldType: "enumeration" as const, bundle: B,
    name: "wrapper", label: "Wrapper", optional: true,
    items: { card: "Card", plain: "Plain", none: "None" },
};

/** The frame of a placed container: the settings of the layout's fieldset. A card needs its label,
 *  tabs have a frame only with one. */
function frameFields(opts: { labelOptional: boolean }): Record<string, IFieldString | IFieldEnumeration | IFieldBoolean> {
    return {
        label: {
            type: "field", fieldType: "string", bundle: B, ...(opts.labelOptional ? { optional: true } : {}),
            name: "label", label: "Label",
        } as IFieldString,
        icon: {
            type: "field", fieldType: "string", bundle: B, optional: true,
            name: "icon", label: "Icon",
        } as IFieldString,
        description: {
            type: "field", fieldType: "string", bundle: B, optional: true,
            name: "description", label: "Description",
        } as IFieldString,
        variant: {
            type: "field", fieldType: "enumeration", bundle: B, optional: true,
            name: "variant", label: "Look",
            items: { section: "Section", bordered: "Bordered", card: "Card" },
        } as IFieldEnumeration,
        collapsible: {
            type: "field", fieldType: "boolean", bundle: B, optional: true,
            name: "collapsible", label: "Collapsible",
        } as IFieldBoolean,
        defaultOpen: {
            type: "field", fieldType: "boolean", bundle: B, optional: true,
            name: "defaultOpen", label: "Open at start",
        } as IFieldBoolean,
    };
}

export function buildSlotElementField(opts: { hid: string }): IFieldBlock {
    const anyFieldReference: IFieldReferenceMultiple = {
        type: "field",
        fieldType: "referenceMultiple",
        bundle: B,
        name: "fieldReference",
        label: "Field",
        references: FIELD_TYPES.map(t => ({ type: fieldTypeOf(t) })),
    };
    return {
        _hid: opts.hid,
        type: "field",
        fieldType: "block",
        bundle: B,
        name: "element",
        label: "Element",
        fields: {
            field: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementField", label: "Field placement",
                fields: {
                    fieldReference: { ...anyFieldReference },
                    wrapper: { ...wrapperField },
                },
            } as IFieldDocument,
            embeddedLayout: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementEmbeddedLayout", label: "Embedded layout",
                fields: {
                    embeddedReference: {
                        type: "field", fieldType: "reference", bundle: B,
                        name: "embeddedReference", label: "Embedded layout",
                        reference: { type: "LayoutEmbedded" },
                    } as IFieldReference,
                },
            } as IFieldDocument,
            text: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementText", label: "Text",
                fields: {
                    body: {
                        type: "field", fieldType: "string", bundle: B,
                        name: "body", label: "Body",
                    } as IFieldString,
                    wrapper: { ...wrapperField },
                },
            } as IFieldDocument,
            display: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementDisplay", label: "Display reference",
                fields: {
                    displayReference: {
                        type: "field", fieldType: "reference", bundle: B,
                        name: "displayReference", label: "Display",
                        reference: { type: "Display" },
                    } as IFieldReference,
                    contentId: {
                        type: "field", fieldType: "string", bundle: B,
                        name: "contentId", label: "Content ID",
                    } as IFieldString,
                    wrapper: { ...wrapperField },
                },
            } as IFieldDocument,
            view: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementView", label: "View reference",
                fields: {
                    viewReference: {
                        type: "field", fieldType: "reference", bundle: B,
                        name: "viewReference", label: "View",
                        reference: { type: "View" },
                    } as IFieldReference,
                    defaultFilter: {
                        type: "field", fieldType: "string", bundle: B, optional: true,
                        name: "defaultFilter", label: "Default filter",
                    } as IFieldString,
                },
            } as IFieldDocument,
            timeline: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementTimeline", label: "Timeline reference",
                fields: {
                    timelineReference: {
                        type: "field", fieldType: "reference", bundle: B,
                        name: "timelineReference", label: "Timeline",
                        reference: { type: "Timeline" },
                    } as IFieldReference,
                },
            } as IFieldDocument,
            badge: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementBadge", label: "Badge",
                fields: {
                    text: {
                        type: "field", fieldType: "string", bundle: B,
                        name: "text", label: "Text",
                    } as IFieldString,
                    color: {
                        type: "field", fieldType: "string", bundle: B, optional: true,
                        name: "color", label: "Color",
                        // Checked as a colour (isColorValue) when it is written.
                        options: { format: "color" },
                    } as IFieldString,
                    icon: {
                        type: "field", fieldType: "string", bundle: B, optional: true,
                        name: "icon", label: "Icon",
                    } as IFieldString,
                    wrapper: { ...wrapperField },
                },
            } as IFieldDocument,
            message: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementMessage", label: "Message",
                fields: {
                    severity: {
                        type: "field", fieldType: "enumeration", bundle: B,
                        name: "severity", label: "Severity",
                        items: {
                            error: "Error", warning: "Warning",
                            success: "Success", info: "Info",
                        },
                    },
                    title: {
                        type: "field", fieldType: "string", bundle: B, optional: true,
                        name: "title", label: "Title",
                    } as IFieldString,
                    body: {
                        type: "field", fieldType: "string", bundle: B,
                        name: "body", label: "Body",
                    } as IFieldString,
                    icon: {
                        type: "field", fieldType: "string", bundle: B, optional: true,
                        name: "icon", label: "Icon",
                    } as IFieldString,
                    wrapper: { ...wrapperField },
                },
            } as IFieldDocument,
            // Version history of the rendered record (entity-agnostic; download
            // of previous file bytes when the record carries a blob).
            versions: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementVersions", label: "Versions",
                fields: {
                    title: {
                        type: "field", fieldType: "string", bundle: B, optional: true,
                        name: "title", label: "Title",
                    } as IFieldString,
                },
            } as IFieldDocument,
            // "Used in" list of the rendered record (generic usage lookup).
            usages: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementUsages", label: "Used in",
                fields: {
                    title: {
                        type: "field", fieldType: "string", bundle: B, optional: true,
                        name: "title", label: "Title",
                    } as IFieldString,
                },
            } as IFieldDocument,
            // The workflows a person can start for the rendered record (the menu triggers of its
            // entity): an optional heading, the look (buttons or links), one group only, and the
            // workflows it leaves out (designer, 2026-11-25).
            workflowActions: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementWorkflowActions", label: "Workflow actions",
                fields: {
                    title: {
                        type: "field", fieldType: "string", bundle: B, optional: true,
                        name: "title", label: "Title",
                    } as IFieldString,
                    style: {
                        type: "field", fieldType: "enumeration", bundle: B, optional: true,
                        name: "style", label: "Look",
                        items: { button: "Buttons", link: "Links" },
                    } as IFieldEnumeration,
                    group: {
                        type: "field", fieldType: "string", bundle: B, optional: true,
                        name: "group", label: "Group",
                        description: "Only the workflows whose start node names this group",
                    } as IFieldString,
                    exclude: {
                        type: "field", fieldType: "referenceMultiple", bundle: B, optional: true,
                        name: "exclude", label: "Leave out",
                        description: "Workflows this element does not show",
                        references: [{ type: "Workflow" }],
                    } as IFieldReferenceMultiple,
                },
            } as IFieldDocument,
            // A card placed in a slot: a container placement with the settings of the layout's
            // fieldset; the placements naming it as their `parent` render inside it.
            fieldset: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementFieldset", label: "Card",
                fields: frameFields({ labelOptional: false }),
            } as IFieldDocument,
            // Tabs placed in a slot: a container placement with one inner slot per tab (its id); the
            // placements naming it and a tab as their `parent` render in that tab. With a label the
            // tabs sit in the frame of a placed card.
            tabs: {
                type: "field", fieldType: "document", bundle: B, optional: true,
                name: "elementTabs", label: "Tabs",
                fields: {
                    tabs: {
                        type: "field", fieldType: "multiple", bundle: B,
                        name: "tabs", label: "Tabs",
                        // The sent tabs win as they are: a tab removed in the designer is gone.
                        options: { updateItems: "replace" },
                        items: {
                            type: "field", fieldType: "document", bundle: B, name: "tab", label: "Tab",
                            fields: {
                                id: {
                                    type: "field", fieldType: "string", bundle: B,
                                    name: "id", label: "Id",
                                } as IFieldString,
                                label: {
                                    type: "field", fieldType: "string", bundle: B,
                                    name: "label", label: "Label",
                                } as IFieldString,
                                icon: {
                                    type: "field", fieldType: "string", bundle: B, optional: true,
                                    name: "icon", label: "Icon",
                                } as IFieldString,
                            },
                        } as IFieldDocument,
                    } as IFieldMultiple,
                    defaultTab: {
                        type: "field", fieldType: "string", bundle: B, optional: true,
                        name: "defaultTab", label: "Open tab at start",
                    } as IFieldString,
                    ...frameFields({ labelOptional: true }),
                },
            } as IFieldDocument,
        },
    };
}
