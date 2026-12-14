import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";
import { buildSlotElementField } from "../../../layout/slotElementSchema.js";
import { buildSlotOverrideFields } from "../../../layout/slotOverrideSchema.js";

/**
 * @file The default input widget type for document fields: it edits the subfields, placed in the
 * slots of a layout; each slot keeps its per-placement overrides like the slots of forms.
 */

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
                            // Read widget, label placement, visibility condition and container, as in the
                            // `layouts` slots of forms and displays.
                            ...buildSlotOverrideFields({
                                displayWidget: "Field__reference.6afe9f8ff189a9e5e6dc55fc",
                                labelPlacement: "Field__enumeration.6afe9f8f7bcea555725fb4f7",
                                condition: "Field__document.6afe9f90397732bd75d6b1c3",
                                conditionFilter: "Field__string.6afe9f90cce3381a8f3c4103",
                                conditionSource: "Field__enumeration.6afe9f904c288923c08db53a",
                                parent: "Field__document.6b14763244b5c20a41a00d5b",
                                parentPlacement: "Field__string.6b14ef8f44a62326d023c5a8",
                                parentSlot: "Field__string.6b1485a31c8275f9e59566c7",
                            }),
                        },
                    },
                },
            },
        },
    }
};

export default InputDocumentDefault;