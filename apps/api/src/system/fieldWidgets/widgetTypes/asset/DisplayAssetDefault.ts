import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * @file Default display widget type of the single `asset` field: a preview tile with click-through
 * to the asset viewer. Options: label mode, tile size and whether the file name shows under the tile.
 */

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
        displayLabel: widgetPreset.displayLabel,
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
        hideFilename: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "hideFilename",
            label: "Hide the file name",
            description: "Show only the preview tile, without the file name under it (e.g. in a table column)",
            optional: true,
        },
    },
};

export default DisplayAssetDefault;
