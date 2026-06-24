import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * Renders a string field that holds a polymorphic content hid
 * (e.g. `Content__masterdata__customers.<oid>`) as a clickable link that jumps
 * to that content. The target type is derived from the hid prefix at click
 * time, so it works across every content type — which is why it's a plain
 * string field, not a typed reference.
 *
 * `systemOnly`: reserved for system configurations (e.g. the version `parent`
 * column). It is NOT offered in the user-facing widget chooser, but the
 * frontend renders it wherever it's wired explicitly.
 */
const DisplayStringContentLink: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a0000000000000000000070",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__string",
    name: "contentLink",
    label: "Content link",
    description: "Renders a content hid as a link that opens that content.",
    systemOnly: true,
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
    },
};
export default DisplayStringContentLink;
