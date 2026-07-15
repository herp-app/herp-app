import type { IFieldWidgetType } from "../../FieldWidgetType.js";

const InputAssetDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6b0000000000000000000201",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__asset",
    name: "assetInputDefault",
    label: "File upload",
    description: "Drop-zone / file picker uploading into the field's asset type",
    configurationSchema: {
        size: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            name: "size",
            label: "Tile size",
            description: "Size of the file tiles / preview thumbnails",
            optional: true,
            items: {
                s: "Small",
                m: "Medium (default)",
                l: "Large",
                xl: "Extra large",
            },
        },
    },
};

export default InputAssetDefault;
