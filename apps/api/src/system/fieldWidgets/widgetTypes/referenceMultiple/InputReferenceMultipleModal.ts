import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * Modal-based picker for `referenceMultiple` fields. Renders a button that
 * shows the current selection's label; clicking opens a modal with a
 * type-picker column on the left and a searchable item list on the right.
 *
 * Generally available via the widget chooser; the Menu Designer uses it
 * by default for `action.link` (see MenuSchema).
 */
const InputReferenceMultipleModal: IFieldWidgetType = {
    _hid: "FieldWidgetType.6920eef100000000000000a1",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__referenceMultiple",
    name: "referenceMultipleModal",
    label: "Reference Multiple Modal Picker",
};

export default InputReferenceMultipleModal;
