import type { IFieldDocument } from "../fields/fields/FieldDocument.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type { IFieldNumber } from "../fields/fields/FieldNumber.js";
import type { IFieldReference } from "../fields/fields/FieldReference.js";
import type { IFieldReferenceMultiple } from "../fields/fields/FieldReferenceMultiple.js";
import type { IFieldString } from "../fields/fields/FieldString.js";
import type { ILayout } from "./Layout.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import fields from "../fields/fields/index.js";


export default function layoutSystemConfiguration () {
    const sysConf = SystemConfigurationService.getInstance();

    // A Element Field to reference all elements that can be placed into slots
    const element: IFieldReferenceMultiple = {
            _hid: "Field__referenceMultiple.708297ce48c577cbe7afae02",
            type: "field",
            fieldType: "referenceMultiple",
            name: "element",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Element",
            references: [
                ...fields.map(instance => ({type: "Field__" + instance.fieldType})),
                {type: "LayoutEmbedded"},
            ],
        };

    // ── Widget Overrides field ──────────────────────────────────────
    // Per-host-form / per-host-display widget overrides: a flat list of
    // `{ element, widget }` entries. The renderer consults this list by
    // field-hid at render time and swaps in the override widget — works
    // for arbitrarily deep nested fields without forcing a cascade of
    // wrapper-widget overrides. See `notes/WIDGET_OVERRIDES_MIGRATION.md`
    // for the migration story replacing `ILayoutConfiguration.for` and
    // `ILayoutSlotMapping.widget`.
    sysConf.setSystemRelevantConfiguration({
        configuration: {
            _hid: "Field__multiple.7282804812af78c44dbad601",
            type: "field",
            fieldType: "multiple",
            name: "widgetOverrides",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Widget Overrides",
            optional: true,
            items: {
                _hid: "Field__document.7282804812af78c44dbad602",
                type: "field",
                fieldType: "document",
                name: "widgetOverride",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: "Widget Override",
                fields: {
                    element,
                    widget: {
                        _hid: "Field__reference.7282808c11ce97c4fb9be001",
                        type: "field",
                        fieldType: "reference",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: "widget",
                        label: "Widget",
                        reference: {
                            type: "FieldWidget",
                        },
                    } as IFieldReference,
                },
            } as IFieldDocument,
        } as IFieldMultiple,
        protectedFields: [],
    });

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
                    for: {
                        ...element,
                        optional: true,
                    },
                    slots: {
                        _hid: "Field__multiple.708280a576cf9ac510a5b035",
                        type: "field",
                        fieldType: "multiple",
                        name: "slots",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        label: "Slots",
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
                            }
                        } as IFieldDocument,
                    } as IFieldMultiple
                }
            } as IFieldDocument,
        } as IFieldMultiple,
        protectedFields: [
            "fields",
        ],
    });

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
        } as ILayout,
        protectedFields: ["root"],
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
        } as ILayout,
        protectedFields: ["root"],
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
        } as ILayout,
        protectedFields: ["root"],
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
        } as ILayout,
        protectedFields: ["root"],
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
        } as ILayout,
        protectedFields: ["root"],
    });
}
