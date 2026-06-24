import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayBlockContent: IFieldWidgetType = {
    _hid: "FieldWidgetType.627cba49f965e3d5ebdb50ba",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__block",
    name: "displayBlockContent",
    label: "Blocks Content",
    description: "Shows the content of the selected block",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        // Per-variant display-widget overrides. Each entry maps a block
        // variant (`element` = the variant FieldDocument's hid) to a
        // FieldWidget that should render that variant's content instead
        // of the variant's own `defaultDisplayWidget`. Absent / empty
        // means "every variant uses its own default widget".
        variants: {
            _hid: "Field__multiple.627cba49f965e3d5ebdb5101",
            type: "field",
            fieldType: "multiple",
            name: "variants",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Variants",
            optional: true,
            items: {
                _hid: "Field__document.627cba49f965e3d5ebdb5102",
                type: "field",
                fieldType: "document",
                name: "variant",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: "Variant",
                fields: {
                    element: {
                        _hid: "Field__string.627cba49f965e3d5ebdb5103",
                        type: "field",
                        fieldType: "string",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: "element",
                        label: "Variant",
                    },
                    widget: {
                        _hid: "Field__string.627cba49f965e3d5ebdb5104",
                        type: "field",
                        fieldType: "string",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: "widget",
                        label: "Widget",
                    },
                },
            },
        },
    }
};

export default DisplayBlockContent;