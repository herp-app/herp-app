import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * Tags input for a LIST of vocabulary values — several keys of a shared list
 * entered quickly through one chips control, with "add new" folded in like the
 * single-value picker (same permission gate, same curated-subset rules).
 */
const InputVocabularyMultipleTags: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a8d565f172c57ae04f62516",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__vocabulary",
    name: "vocabularyTagsInput",
    label: "Tags",
    multiple: true,
    configurationSchema: {
        addLabel: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "addLabel",
            label: "Add label",
            description: "Wording of the entry that creates a new value",
            optional: true,
        },
    },
};

export default InputVocabularyMultipleTags;
