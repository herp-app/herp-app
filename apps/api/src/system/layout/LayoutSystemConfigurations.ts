import type { IFieldDocument } from "../fields/fields/FieldDocument.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type { IFieldReference } from "../fields/fields/FieldReference.js";
import type { IFieldString } from "../fields/fields/FieldString.js";
import type { IFieldEnumeration } from "../fields/fields/FieldEnumeration.js";
import type { ILayout } from "./Layout.js";
import { defaultSidebarRail } from "herp-types";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { buildSlotElementField } from "./slotElementSchema.js";
import { buildSlotOverrideFields } from "./slotOverrideSchema.js";
import { SYSTEM_PAGE_LAYOUTS } from "./systemPageLayouts.js";

/**
 * @file System configurations of the layout module: the shared `layouts` field of forms and
 * displays (layout reference plus slot mappings with a stable id, element, widget, read widget, label
 * placement, visibility conditions and the container a placement sits in, plus visibility groups) and the built-in layouts: the page types
 * of systemPageLayouts.ts (simple record page, card, row, embedded record; handover 10.3) and the older
 * one/two/three columns and sidebar right/left, each of those with the default sidebar rail (activity
 * section) switched on; apps and configurations still use them.
 */

export default function layoutSystemConfiguration () {
    const sysConf = SystemConfigurationService.getInstance();

    // The slot element. The shared factory (slotElementSchema.ts) keeps the
    // InputDocumentDefault / DisplayDocumentDefault widget schemas in
    // lock-step with the form/display `layouts[].slots[].element`.
    const element = buildSlotElementField({ hid: "Field__block.708297ce48c577cbe7afae02" });

    // A Layout Field - can be used everywhere a layout is needed
    sysConf.setSystemRelevantConfiguration({
        configuration: {
            _hid: "Field__multiple.7082804812af78c44dbad535",
            type: "field",
            fieldType: "multiple",
            name: "layouts",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Layouts",
            optional: true,
            items: {
                _hid: "Field__document.7082804812af78c44dbad535",
                type: "field",
                fieldType: "document",
                name: "layout",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: "Layout",
                fields: {
                    layout: {
                        _hid: "Field__reference.7082808c11ce97c4fb9be0bd",
                        type: "field",
                        fieldType: "reference",
                        name: "layout",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        label: "Layout to use",
                        reference: {
                            type: "Layout",
                        }
                    } as IFieldReference,
                    slots: {
                        _hid: "Field__multiple.708280a576cf9ac510a5b035",
                        type: "field",
                        fieldType: "multiple",
                        name: "slots",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        label: "Slots",
                        // Every placement carries a stable `_hid` (Item.<24 hex>): an update pairs a
                        // placement with its previous state by it, not by its position, and a
                        // delivery tells the placements of several parties apart by it (configurationListMerge).
                        options: { stableItemIds: true },
                        items: {
                            _hid: "Field__document.70829771a878a1cbb36ca6ad",
                            type: "field",
                            fieldType: "document",
                            name: "slot",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            label: "Slot",
                            fields: {
                                slotId: {
                                    _hid: "Field__string.70829abf19f668ccd1233d34",
                                    type: "field",
                                    fieldType: "string",
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "slotId",
                                    label: "Slot ID",
                                } as IFieldString,
                                element,
                                widget: {
                                    _hid: "Field__reference.72790e22e7ffee6d02573da1",
                                    type: "field",
                                    fieldType: "reference",
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "widget",
                                    label: "Widget",
                                    optional: true,
                                    reference: {
                                        type: "FieldWidget"
                                    }
                                },
                                // Read widget, label placement, visibility condition and container of the placement.
                                ...buildSlotOverrideFields({
                                    displayWidget: "Field__reference.6ae7470d707d19213d88095c",
                                    labelPlacement: "Field__enumeration.6ae7470d8520a27cee1f86e0",
                                    condition: "Field__document.70c0000000000000000000c1",
                                    conditionFilter: "Field__string.70c0000000000000000000c2",
                                    conditionSource: "Field__enumeration.70c0000000000000000000c3",
                                    parent: "Field__document.6b14b3396ebeee0c3e4e3f76",
                                    parentPlacement: "Field__string.6b148787d9ef42a1b6c64cb4",
                                    parentSlot: "Field__string.6b14d627a10ef8c679e3cb10",
                                }),
                            }
                        } as IFieldDocument,
                    } as IFieldMultiple,
                    // Structural / shared conditional visibility (consumer-side).
                    // Each group carries one JSON-serialized IFilter and the node
                    // ids / slotIds it gates — nothing is written into the reusable
                    // layout structure.
                    visibilityGroups: {
                        _hid: "Field__multiple.70c0000000000000000000c4",
                        type: "field",
                        fieldType: "multiple",
                        name: "visibilityGroups",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        label: "Visibility groups",
                        optional: true,
                        items: {
                            _hid: "Field__document.70c0000000000000000000c5",
                            type: "field",
                            fieldType: "document",
                            name: "visibilityGroup",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            label: "Visibility group",
                            fields: {
                                name: {
                                    _hid: "Field__string.70c0000000000000000000c6",
                                    type: "field", fieldType: "string", bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "name", label: "Name",
                                } as IFieldString,
                                filter: {
                                    _hid: "Field__string.70c0000000000000000000c7",
                                    type: "field", fieldType: "string", bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "filter", label: "Filter",
                                    description: "JSON-serialized IFilter; members hidden when false.",
                                    optional: true,
                                } as IFieldString,
                                source: {
                                    _hid: "Field__enumeration.70c0000000000000000000c8",
                                    type: "field", fieldType: "enumeration", bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "source", label: "Source", optional: true,
                                    items: { content: "Content", form: "Form", user: "User" },
                                } as IFieldEnumeration,
                                members: {
                                    _hid: "Field__multiple.70c0000000000000000000c9",
                                    type: "field", fieldType: "multiple", bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: "members", label: "Members", optional: true,
                                    items: {
                                        _hid: "Field__string.70c0000000000000000000ca",
                                        type: "field", fieldType: "string", bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                        name: "items", label: "Member",
                                    } as IFieldString,
                                } as IFieldMultiple,
                            },
                        } as IFieldDocument,
                    } as IFieldMultiple,
                }
            } as IFieldDocument,
        } as IFieldMultiple,
        protectedFields: [
            "fields",
        ],
    });

    // The page types (systemPageLayouts.ts): their frame is fixed like the older layouts'.
    for (const layout of SYSTEM_PAGE_LAYOUTS) {
        sysConf.setConfiguration({ configuration: layout, protectedFields: ["root", "sidebarRail"] });
    }

    // one column layout
    sysConf.setConfiguration({
        configuration: {
            _hid: "Layout.70866b7a6a08f4edbfecbce8",
            type: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "one_column",
            label: "One Column",
            description: "One single column",
            template: true,
            root: {
                id: "root",
                layout: "stack",
                gap: "md",
                elements: [
                    { slot: { id: "main" } },
                ],
            },
            // Every built-in layout offers the sidebar rail with its activity section.
            sidebarRail: defaultSidebarRail(),
        } as ILayout,
        protectedFields: ["root", "sidebarRail"],
    });

    // Two column layout
    sysConf.setConfiguration({
        configuration: {
            _hid: "Layout.70866b7a6a08f4edbfecbd41",
            type: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "two_columns",
            label: "Two Columns",
            description: "Two equal columns",
            template: true,
            root: {
                id: "root",
                layout: "stack",
                gap: "md",
                elements: [
                    {
                        region: {
                            id: "region-top",
                            layout: "grid",
                            columns: [{ span: 12 }],
                            elements: [
                                { slot: { id: "top" } },
                            ],
                        },
                    },
                    {
                        region: {
                            id: "region-middle",
                            layout: "grid",
                            columns: [{ span: 6 }, { span: 6 }],
                            gap: "sm",
                            elements: [
                                { slot: { id: "left" } },
                                { slot: { id: "right" } },
                            ],
                        },
                    },
                    {
                        region: {
                            id: "region-bottom",
                            layout: "grid",
                            columns: [{ span: 12 }],
                            elements: [
                                { slot: { id: "bottom" } },
                            ],
                        },
                    },
                ],
            },
            // Every built-in layout offers the sidebar rail with its activity section.
            sidebarRail: defaultSidebarRail(),
        } as ILayout,
        protectedFields: ["root", "sidebarRail"],
    });

    // Three column layout
    sysConf.setConfiguration({
        configuration: {
            _hid: "Layout.70866b7a6a08f4edbfecbd62",
            type: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "three_columns",
            label: "Three Columns",
            description: "Three equal columns",
            template: true,
            root: {
                id: "root",
                layout: "stack",
                gap: "md",
                elements: [
                    {
                        region: {
                            id: "region-top",
                            layout: "grid",
                            columns: [{ span: 12 }],
                            elements: [
                                { slot: { id: "top" } },
                            ],
                        },
                    },
                    {
                        region: {
                            id: "region-middle",
                            layout: "grid",
                            columns: [{ span: 4 }, { span: 4 }, { span: 4 }],
                            gap: "sm",
                            elements: [
                                { slot: { id: "left" } },
                                { slot: { id: "middle" } },
                                { slot: { id: "right" } },
                            ],
                        },
                    },
                    {
                        region: {
                            id: "region-bottom",
                            layout: "grid",
                            columns: [{ span: 12 }],
                            elements: [
                                { slot: { id: "bottom" } },
                            ],
                        },
                    },
                ],
            },
            // Every built-in layout offers the sidebar rail with its activity section.
            sidebarRail: defaultSidebarRail(),
        } as ILayout,
        protectedFields: ["root", "sidebarRail"],
    });


    // Sidebar right
    sysConf.setConfiguration({
        configuration: {
            _hid: "Layout.69bbb7886e7748fad098bdf1",
            type: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "sidebar_right",
            label: "Sidebar right",
            description: "A smaller bar on the right side",
            template: true,
            root: {
                id: "root",
                layout: "stack",
                gap: "md",
                elements: [
                    {
                        region: {
                            id: "region-top",
                            layout: "grid",
                            columns: [{ span: 12 }],
                            elements: [
                                { slot: { id: "top" } },
                            ],
                        },
                    },
                    {
                        region: {
                            id: "region-middle",
                            layout: "grid",
                            columns: [{ span: 9 }, { span: 3 }],
                            gap: "sm",
                            elements: [
                                { slot: { id: "left" } },
                                { slot: { id: "right" } },
                            ],
                        },
                    },
                    {
                        region: {
                            id: "region-bottom",
                            layout: "grid",
                            columns: [{ span: 12 }],
                            elements: [
                                { slot: { id: "bottom" } },
                            ],
                        },
                    },
                ],
            },
            // Every built-in layout offers the sidebar rail with its activity section.
            sidebarRail: defaultSidebarRail(),
        } as ILayout,
        protectedFields: ["root", "sidebarRail"],
    });


    // Sidebar right
    sysConf.setConfiguration({
        configuration: {
            _hid: "Layout.69bbb78109dc646706b8eeb1",
            type: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "sidebar_left",
            label: "Sidebar left",
            description: "A smaller bar on the left side",
            template: true,
            root: {
                id: "root",
                layout: "stack",
                gap: "md",
                elements: [
                    {
                        region: {
                            id: "region-top",
                            layout: "grid",
                            columns: [{ span: 12 }],
                            elements: [
                                { slot: { id: "top" } },
                            ],
                        },
                    },
                    {
                        region: {
                            id: "region-middle",
                            layout: "grid",
                            columns: [{ span: 3 }, { span: 9 }],
                            gap: "sm",
                            elements: [
                                { slot: { id: "left" } },
                                { slot: { id: "right" } },
                            ],
                        },
                    },
                    {
                        region: {
                            id: "region-bottom",
                            layout: "grid",
                            columns: [{ span: 12 }],
                            elements: [
                                { slot: { id: "bottom" } },
                            ],
                        },
                    },
                ],
            },
            // Every built-in layout offers the sidebar rail with its activity section.
            sidebarRail: defaultSidebarRail(),
        } as ILayout,
        protectedFields: ["root", "sidebarRail"],
    });
}
