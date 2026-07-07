import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/** Combined widget for `FieldMultiple` with `items: asset` — multi-file
 *  upload managing the whole list (drop several files, remove, reorder). */
const InputAssetMultipleDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6b0000000000000000000203",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__asset",
    name: "assetMultipleInputDefault",
    label: "File upload (list)",
    description: "Multi-file drop-zone managing a list of assets",
    multiple: true,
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

export default InputAssetMultipleDefault;
