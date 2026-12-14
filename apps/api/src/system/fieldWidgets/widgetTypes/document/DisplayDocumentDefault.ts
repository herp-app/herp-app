import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";
import { buildSlotElementField } from "../../../layout/slotElementSchema.js";
import { buildSlotOverrideFields } from "../../../layout/slotOverrideSchema.js";

/**
 * @file The default display widget type for document fields: it shows the subfields, placed in the
 * slots of a layout; each slot keeps its per-placement overrides like the slots of displays.
 */

const DisplayDocumentDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.627ccec6bfd48e67365264fe",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__document",
    name: "documentDefaultDisplay",
    label: "Subfields in a Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        layout: {
            _hid: "Field__document.627ccec6bfd48e6736526501",
            type: "field",
            fieldType: "document",
            name: "layout",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Layout",
            optional: true,
            fields: {
                layout: {
                    _hid: "Field__reference.627ccec6bfd48e6736526502",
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
                    _hid: "Field__multiple.627ccec6bfd48e6736526503",
                    type: "field",
                    fieldType: "multiple",
                    name: "slots",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    label: "Slots",
                    items: {
                        _hid: "Field__document.627ccec6bfd48e6736526504",
                        type: "field",
                        fieldType: "document",
                        name: "slot",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        label: "Slot",
                        fields: {
                            slotId: {
                                _hid: "Field__string.627ccec6bfd48e6736526505",
                                type: "field",
                                fieldType: "string",
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                name: "slotId",
                                label: "Slot ID",
                            },
                            // Block-shape element (`field`/`embeddedLayout`/…).
                            // Same schema as the slot element of top-level layouts.
                            element: buildSlotElementField({ hid: "Field__block.627ccec6bfd48e6736526506" }),
                            widget: {
                                _hid: "Field__reference.627ccec6bfd48e6736526507",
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
                                displayWidget: "Field__reference.6afe9f9050aded5d8265b08c",
                                labelPlacement: "Field__enumeration.6afe9f90fadd03603dc92966",
                                condition: "Field__document.6afe9f91caaa001a43c0c86f",
                                conditionFilter: "Field__string.6afe9f910196d3b9c19459aa",
                                conditionSource: "Field__enumeration.6afe9f9153dfbc822aaa8b7e",
                                parent: "Field__document.6b14c8c560c7ad37c73836a7",
                                parentPlacement: "Field__string.6b141f18466c640aede293b8",
                                parentSlot: "Field__string.6b1437b869697fdda90e9510",
                            }),
                        },
                    },
                },
            },
        },
    }
};

export default DisplayDocumentDefault;