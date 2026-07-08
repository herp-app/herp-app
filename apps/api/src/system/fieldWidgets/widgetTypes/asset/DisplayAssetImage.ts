import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * Display widget placed on an asset's `blob` field: renders the asset's own
 * image. `variant: thumb` = a small preview tile (search rows), `variant: full`
 * = the large original image (detail view). Bound to `Field__document` (the
 * blob handle); the record hid is read from the surrounding Display context.
 */
const DisplayAssetImage: IFieldWidgetType = {
    _hid: "FieldWidgetType.6b0000000000000000000210",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__document",
    name: "assetImageDisplay",
    label: "Asset image",
    description: "Renders the asset's own image — a preview thumb or the large original.",
    configurationSchema: {
        variant: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            name: "variant",
            label: "Variant",
            description: "Preview thumb (small) or the large original image",
            optional: true,
            items: {
                thumb: "Preview thumb",
                full: "Large original",
            },
        },
        size: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            name: "size",
            label: "Thumb size",
            description: "Tile size when variant is a preview thumb",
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

export default DisplayAssetImage;
