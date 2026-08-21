import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * Picker for a shared value list. Users with the `vocabulary:extend`
 * permission can add a term without leaving the form — which is the point of
 * the field type: a new colour appears during work, not during configuration.
 */
const InputVocabularyDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a87d8c19bc876ae4968eaab",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__vocabulary",
    name: "vocabularyInputDefault",
    label: "Selection list",
    description: "Pick a value from the shared list, and add one when allowed",
    configurationSchema: {
        addLabel: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "addLabel",
            label: "Add option text",
            description: "Wording of the entry that creates a new value",
            optional: true,
        },
    },
};

export default InputVocabularyDefault;
