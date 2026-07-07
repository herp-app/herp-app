import type { IFieldWidgetType } from "../../FieldWidgetType.js";

const DisplayAssetDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6b0000000000000000000202",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__asset",
    name: "assetDisplayDefault",
    label: "File gallery",
    description: "Preview thumbnails with click-through to the asset viewer",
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

export default DisplayAssetDefault;
