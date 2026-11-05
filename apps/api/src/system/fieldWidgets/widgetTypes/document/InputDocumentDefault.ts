import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";
import { buildSlotElementField } from "../../../layout/slotElementSchema.js";

/** @file The default input widget type for document fields: it edits the subfields, placed in the slots of a layout. */

const InputDocumentDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6274fde3a131b5453395861c",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__document",
    name: "documentDefault",
    label: "Document Default Input",
    configurationSchema: {
        hideLabel: widgetPreset.hideLabel,
        disableCard: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "disableCard",
            label: "Disable Card Look?",
            optional: true,
        },
        layout: {
            _hid: "Field__document.6274fde3a131b545339586a1",
            type: "field",
            fieldType: "document",
            name: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Layout",
            optional: true,
            fields: {
                layout: {
                    _hid: "Field__reference.6274fde3a131b545339586a2",
                    type: "field",
                    fieldType: "reference",
                    name: "layout",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    label: "Layout to use",
                    reference: {
                        type: "Layout",
                    },
                },
                slots: {
                    _hid: "Field__multiple.6274fde3a131b545339586a3",
                    type: "field",
                    fieldType: "multiple",
                    name: "slots",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    label: "Slots",
                    items: {
                        _hid: "Field__document.6274fde3a131b545339586a4",
                        type: "field",
                        fieldType: "document",
                        name: "slot",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        label: "Slot",
                        fields: {
                            slotId: {
                                _hid: "Field__string.6274fde3a131b545339586a5",
                                type: "field",
                                fieldType: "string",
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                name: "slotId",
                                label: "Slot ID",
                            },
                            // Block-shape element (`field`/`embeddedLayout`/…).
                            // Same schema as the slot element of top-level layouts.
                            element: buildSlotElementField({ hid: "Field__block.6274fde3a131b545339586a6" }),
                            widget: {
                                _hid: "Field__reference.6274fde3a131b545339586a7",
                                type: "field",
                                fieldType: "reference",
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                name: "widget",
                                label: "Widget",
                                optional: true,
                                reference: { type: "FieldWidget" },
                            },
                        },
                    },
                },
            },
        },
    }
};

export default InputDocumentDefault;