import FieldMultipleDefault from "./multiple/FieldMultipleDefault";
import FieldMultipleTextDisplay from "./multiple/FieldMultipleTextDisplay";
import FieldDateDefault from "./date/FieldDateDefault";
import FieldDateRelative from "./date/FieldDateRelative";
import FieldReferenceDefault from "./reference/FieldReferenceDefault";
import FieldStringDefault from "./string/FieldStringDefault";
import FieldMultipleStringDefault from "./string/FieldMultipleStringDefault";
import FieldEnumerationDefault from "./enumeration/FieldEnumerationDefault";
import FieldBlockDefault from "./block/FieldBlockDefault";
import FieldNumberDefault from "./number/FieldNumberDefault";
import FieldStringMarkdown from "./string/FieldStringMarkdown";
import FieldMultipleEnumerationTags from "./enumeration/FieldMultipleEnumerationTags";
import FieldEnumerationTag from "./enumeration/FieldEnumerationTag";
import FieldDocumentDefault from "./document/FieldDocumentDefault";
import FieldReferenceUser from "./reference/FieldReferenceUser";
import FieldReferenceUsers from "./reference/FieldReferenceUsers";
import FieldBlockContent from "./block/FieldBlockContent";
import FieldDocumentContent from "./document/FieldDocumentContent";
import FieldReferenceContent from "./reference/FieldReferenceContent";
import FieldReferenceTextDisplay from "./reference/FieldReferenceTextDisplay";
import FieldReferenceBackwardsDefault from "./referenceBackwards/FieldReferenceBackwardsDefault";
import FieldReferenceMultipleDefault from "./referenceMultiple/FieldReferenceMultipleDefault";
import FieldStringIcon from "./string/FieldStringIcon";
import FieldStringColor from "./string/FieldStringColor";
import FieldStringContentLink from "./string/FieldStringContentLink";
import FieldBooleanDefault from "./boolean/FieldBooleanDefault";
import FieldAssetDefault from "./asset/FieldAssetDefault";
import FieldAssetImage from "./asset/FieldAssetImage";
import FieldMultipleAssetDefault from "./asset/FieldMultipleAssetDefault";
import FieldDynamicDocumentValuesDefault from "./dynamicDocument/FieldDynamicDocumentValuesDefault";
import FieldDynamicDocumentSchemaDefault from "./dynamicDocument/FieldDynamicDocumentSchemaDefault";
import FieldVocabularyDefault from "./vocabulary/FieldVocabularyDefault";
import FieldMultipleVocabularyTags from "./vocabulary/FieldMultipleVocabularyTags";
import FieldMeasureDefault from "./measure/FieldMeasureDefault";
import FieldPercentageDefault from "./percentage/FieldPercentageDefault";
import FieldDateOnlyDefault from "./dateOnly/FieldDateOnlyDefault";
import FieldDateRangeDefault from "./dateRange/FieldDateRangeDefault";
import FieldPhoneDefault from "./phone/FieldPhoneDefault";
import FieldKeyValueDefault from "./keyValue/FieldKeyValueDefault";
import FieldSecretDefault from "./secret/FieldSecretDefault";

/**
 * @file The registry of the display widgets: by component name for the default widget of a field
 * type, and by field widget type hid.
 */

/**
 * @file Registry of the display widgets: the default widget per field type (`Field<Type>Default`,
 * for a multiple `FieldMultiple<ItemType>Default`) and the component of every display widget type
 * hid the API defines.
 */

// {FieldType}{?SubfieldType}{ViewWidgetName}
const Widgets: {[key: string]: any} = {
    FieldDefaultDefault: FieldStringDefault,
    FieldDateDefault: FieldDateDefault,
    // A date-only field without its own display widget shows its day in the locale, not the raw ISO.
    FieldDateOnlyDefault: FieldDateOnlyDefault,
    // A date range shows its range in the display zone, an all-day range its days as they are.
    FieldDateRangeDefault,
    FieldReferenceDefault: FieldReferenceDefault,
    FieldReferenceBackwardsDefault: FieldReferenceBackwardsDefault,
    FieldReferenceMultipleDefault,
    FieldMultipleDefault: FieldMultipleDefault,
    FieldMultipleStringDefault: FieldMultipleStringDefault,
    FieldEnumerationDefault: FieldEnumerationDefault,
    FieldBlockDefault: FieldBlockDefault,
    FieldNumberDefault: FieldNumberDefault,
    FieldDocumentDefault: FieldDocumentDefault,
    FieldBooleanDefault: FieldBooleanDefault,
    FieldAssetDefault: FieldAssetDefault,
    FieldMultipleAssetDefault: FieldMultipleAssetDefault,
    FieldMeasureDefault,
    FieldDynamicDocumentValuesDefault: FieldDynamicDocumentValuesDefault,
    FieldDynamicDocumentSchemaDefault: FieldDynamicDocumentSchemaDefault,
    FieldVocabularyDefault: FieldVocabularyDefault,
    FieldKeyValueDefault,
    FieldSecretDefault,
}

const WidgetsById: {[key: string]: any} = {

    // Secret
    "FieldWidgetType.6aeb3b50bbc06c0cc3d3de9d": FieldSecretDefault,

    // String
    "FieldWidgetType.6278f377f8755779ff3fbb85": FieldStringDefault,
    "FieldWidgetType.61e53e157c62f97ffb5b2401": FieldStringMarkdown,
    "FieldWidgetType.67ce1a01b3f4e7a1c0d5e002": FieldStringIcon,
    "FieldWidgetType.67ce1a01b3f4e7a1c0d5e004": FieldStringColor,
    "FieldWidgetType.6a0000000000000000000070": FieldStringContentLink,

    // Measure
    "FieldWidgetType.6a8d84cb89b110e042f9f9d7": FieldMeasureDefault,

    // Percentage
    "FieldWidgetType.6a8dfe2bfce09eb04ab2e56a": FieldPercentageDefault,

    // DateOnly
    "FieldWidgetType.6a8dff144bdd94eaaec29aea": FieldDateOnlyDefault,

    // DateRange
    "FieldWidgetType.6b05efe89944e82d4a1ed08f": FieldDateRangeDefault,

    // Phone
    "FieldWidgetType.6a8dfff42bbf5617f861dd99": FieldPhoneDefault,

    // Boolean
    "FieldWidgetType.6283ac55c90b46975df3c679": FieldBooleanDefault,

    // Asset
    "FieldWidgetType.6b0000000000000000000202": FieldAssetDefault,
    "FieldWidgetType.6b0000000000000000000204": FieldMultipleAssetDefault,
    "FieldWidgetType.6b0000000000000000000210": FieldAssetImage,

    // Date
    "FieldWidgetType.6a0000000000000000000090": FieldDateDefault,
    "FieldWidgetType.6a0000000000000000000088": FieldDateRelative, // legacy, see FieldDateRelative

    // Number
    "FieldWidgetType.6283919b4b435487213731d6": FieldNumberDefault,

    // Enumeration
    "FieldWidgetType.6283a9f7ab7ea5c06a410dfb": FieldEnumerationDefault,
    "FieldWidgetType.61ee70a5399d147f6693b1ab": FieldMultipleEnumerationTags,
    "FieldWidgetType.6af1d5afd88eb8163fd585f6": FieldEnumerationTag,

    // Reference
    "FieldWidgetType.627a2496d4c92b2920742dec": FieldReferenceUser,
    "FieldWidgetType.627a29a49352b91ce12e6258": FieldReferenceUsers,
    "FieldWidgetType.627cb090a66a6b8aabda1533": FieldReferenceContent,
    "FieldWidgetType.6a0000000000000000000080": FieldReferenceTextDisplay,

    // Reference Backwards
    "FieldWidgetType.62bab957b419df63d78bedb4": FieldReferenceBackwardsDefault,
    // Reuse the forward-reference components: both fetch the referenced content
    // (by hid / reference.type) and resolve the same way for a backwards field.
    "FieldWidgetType.6a0000000000000000000082": FieldReferenceTextDisplay,
    "FieldWidgetType.6a0000000000000000000083": FieldReferenceContent,

    // Reference Multiple (one link to a record of one of several — or any — entities)
    "FieldWidgetType.6283b01a50894e1fd60293c2": FieldReferenceMultipleDefault,

    // Block
    "FieldWidgetType.627cb9fb5b21665cf0af70ed": FieldBlockDefault,
    "FieldWidgetType.627cba49f965e3d5ebdb50ba":  FieldBlockContent,

    // Document
    "FieldWidgetType.627ccec6bfd48e67365264fe": FieldDocumentDefault,
    "FieldWidgetType.627cd741d0872e395735d841": FieldDocumentContent,

    // Multiple
    "FieldWidgetType.6283a677b7f8f87363a48597": FieldMultipleDefault,
    "FieldWidgetType.6a0000000000000000000085": FieldMultipleTextDisplay,

    // Dynamic document
    "FieldWidgetType.6a8c5e114f7a8d1e079e89d0": FieldDynamicDocumentValuesDefault,
    "FieldWidgetType.6a8c5e1278c497f8d502b73f": FieldDynamicDocumentSchemaDefault,

    // Vocabulary
    "FieldWidgetType.6a8c5e12957ed61ad61a5739": FieldVocabularyDefault,
    "FieldWidgetType.6af5e72bec7c3763eb554cac": FieldMultipleVocabularyTags,

    // Key value
    "FieldWidgetType.68123a01b3f4e7a1c0d6a002": FieldKeyValueDefault,
}

export function getDisplayWidgetById (id: string): any | undefined {
    if (WidgetsById[id]) return WidgetsById[id];
}

/**
 * Whether the widget of the given widget-type hid renders a whole document
 * through a Display layout (`rendersDocument` on the component). Consumers with
 * room for a single value only — a timeline change line, a table cell — use
 * this to fall back to the field type's own widget instead.
 */
export function rendersDocument (widgetTypeHid: string): boolean {
    return getDisplayWidgetById(widgetTypeHid)?.rendersDocument === true;
}

export default Widgets;