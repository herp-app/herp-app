import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * @file The "vocabularyTagsDisplay" widget type: shows a list of vocabulary terms as chips in one
 * row, each with its label and filled with the term's colour when it has one.
 */

/**
 * Chips for a LIST of vocabulary values. A key the vocabulary does not know
 * shows as the raw key, like the single display; a retired term keeps its
 * label and colour.
 * The colour comes from the term itself, so curators change it in the
 * vocabulary manager and every tags display follows.
 */
const DisplayVocabularyMultipleTags: IFieldWidgetType = {
    _hid: "FieldWidgetType.6af5e72bec7c3763eb554cac",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__vocabulary",
    name: "vocabularyTagsDisplay",
    label: "Tags",
    description: "Shows the terms as chips in the color of each term",
    multiple: true,
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        size: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            name: "size",
            label: "Chip size",
            optional: true,
            items: {
                small: "Small",
                medium: "Medium (default)",
            },
        },
    },
};

export default DisplayVocabularyMultipleTags;
