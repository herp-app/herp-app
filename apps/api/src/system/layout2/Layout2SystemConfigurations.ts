import type { IFieldDocument } from "../fields/fields/FieldDocument.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type { IFieldNumber } from "../fields/fields/FieldNumber.js";
import type { IFieldReference } from "../fields/fields/FieldReference.js";
import type { IFieldReferenceMultiple } from "../fields/fields/FieldReferenceMultiple.js";
import type { IFieldString } from "../fields/fields/FieldString.js";
import type { ILayout2 } from "./Layout2.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import fields from "../fields/fields/index.js";


export default function layout2SystemConfiguration () {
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

    // A Layout2 Field - can be used everywhere a layout2 is needed
    sysConf.setSystemRelevantConfiguration({
        configuration: {
            _hid: "Field__multiple.7082804812af78c44dbad535",
            type: "field",
            fieldType: "multiple",
            name: "layouts2",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Layouts2",
            optional: true,
            items: {
                _hid: "Field__document.7082804812af78c44dbad535",
                type: "field",
                fieldType: "document",
                name: "layout2",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: "Layout2",
                fields: {
                    layout: {
                        _hid: "Field__reference.7082808c11ce97c4fb9be0bd",
                        type: "field",
                        fieldType: "reference",
                        name: "layout",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        label: "Layout2 to use",
                        reference: {
                            type: "Layout2",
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
            _hid: "Layout2.70866b7a6a08f4edbfecbce8",
            type: "layout2",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "one_column",
            label: "One Column",
            template: true,
            root: {
                id: "root",
                layout: "stack",
                gap: "md",
                elements: [
                    { slot: { id: "slot-main" } },
                ],
            },
        } as ILayout2,
        protectedFields: [],
    });

    // Two column layout
    sysConf.setConfiguration({
        configuration: {
            _hid: "Layout2.70866b7a6a08f4edbfecbd41",
            type: "layout2",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "two_columns",
            label: "Two Columns",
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
                                { slot: { id: "slot-top" } },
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
                                { slot: { id: "slot-left" } },
                                { slot: { id: "slot-right" } },
                            ],
                        },
                    },
                    {
                        region: {
                            id: "region-bottom",
                            layout: "grid",
                            columns: [{ span: 12 }],
                            elements: [
                                { slot: { id: "slot-bottom" } },
                            ],
                        },
                    },
                ],
            },
        } as ILayout2,
        protectedFields: [],
    });

    // Three column layout
    sysConf.setConfiguration({
        configuration: {
            _hid: "Layout2.70866b7a6a08f4edbfecbd62",
            type: "layout2",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "three_columns",
            label: "Three Columns",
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
                                { slot: { id: "slot-top" } },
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
                                { slot: { id: "slot-left" } },
                                { slot: { id: "slot-middle" } },
                                { slot: { id: "slot-right" } },
                            ],
                        },
                    },
                    {
                        region: {
                            id: "region-bottom",
                            layout: "grid",
                            columns: [{ span: 12 }],
                            elements: [
                                { slot: { id: "slot-bottom" } },
                            ],
                        },
                    },
                ],
            },
        } as ILayout2,
        protectedFields: [],
    });
}
