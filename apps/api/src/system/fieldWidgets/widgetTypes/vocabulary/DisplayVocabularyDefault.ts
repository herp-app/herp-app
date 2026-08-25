import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * Resolves a stored term KEY to its readable label through the vocabulary the
 * field is bound to. A key the vocabulary no longer knows (or a retired term)
 * still renders — as the raw key — so stored records stay readable.
 */
const DisplayVocabularyDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a8c5e12957ed61ad61a5739",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__vocabulary",
    name: "vocabularyDefaultDisplay",
    label: "Vocabulary Display",
    description: "Shows the term's label instead of its stored key",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayVocabularyDefault;
