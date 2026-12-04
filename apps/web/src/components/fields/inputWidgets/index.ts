import FieldDocumentDefault from "./document/FieldDocumentDefault";
import FieldMultipleDefault from "./multiple/FieldMultipleDefault";
import FieldStringDefault from "./string/FieldStringDefault";
import FieldReferenceDefault from "./reference/FieldReferenceDefault";
import FieldBooleanDefault from "./boolean/FieldBooleanDefault";
import FieldMultipleStringDefault from "./string/FieldMultipleStringDefault";
import FieldPasswordDefault from "./password/FieldPasswordDefault";
import FieldSecretDefault from "./secret/FieldSecretDefault";
import FieldSerialDefault from "./serial/FieldSerialDefault";
import FieldEnumerationDefault from "./enumeration/FieldEnumerationDefault";
import FieldBlockDefault from "./block/FieldBlockDefault";
import FieldMultipleBlockDefault from "./block/FieldMultipleBlockDefault/FieldMultipleBlockDefault";
import FieldNumberDefault from "./number/FieldNumberDefault";
import FieldDateDefault from "./date/FieldDateDefault";
import FieldStringMultiline from "./string/FieldStringMultiline";
import FieldStringMarkdown from "./string/FieldStringMarkdown";
import FieldMultipleEnumerationTags from "./enumeration/FieldMultipleEnumerationTags";
import FieldReferenceViewForm from "./reference/FieldReferenceViewForm/FieldReferenceViewForm";
import FieldNumberUnits from "./number/FieldNumberUnits";
import FieldBlockDropDown from "./block/FieldBlockDropDown";
import FieldMultipleOneLine from "./multiple/FieldMultipleOneLine";
import FieldReferenceUser from "./reference/FieldReferenceUser";
import FieldReferenceBackwardsDefault from "./referenceBackwards/FieldReferenceBackwardsDefault/FieldReferenceBackwardsDefault";
import FieldDocumentEmbedded from "./document/FieldDocumentEmbedded";
import FieldBlockButtonGroup from "./block/FieldBlockButtonGroup";
import FieldMultipleReferencesViewForm from "./reference/FieldMultipleReferenceViewForm/FieldMultipleReferencesViewForm";
import FieldReferenceMultipleDefault from "./referenceMultiple/FieldReferenceMultipleDefault";
import FieldReferenceMultipleModal from "./referenceMultiple/FieldReferenceMultipleModal";
import FieldReferenceValueSticky from "./reference/FieldReferenceValueSticky";
import FieldStringIcon from "./string/FieldStringIcon";
import FieldStringColor from "./string/FieldStringColor";
import FieldStringMachineName from "./string/FieldStringMachineName";
import FieldStringFieldSelector from "./string/FieldStringFieldSelector";
import FieldMultipleFieldSelector from "./string/FieldMultipleFieldSelector";
import FieldStringWorkflowTriggerSelector from "./string/FieldStringWorkflowTriggerSelector";
import FieldKeyValueDefault from "./keyValue/FieldKeyValueDefault";
import FieldKeyValueBindings from "./keyValue/FieldKeyValueBindings";
import FieldFilterChips from "./filter/FieldFilterChips";
import FieldUnknownDefault from "./unknown/FieldUnknownDefault";
import FieldAssetDefault from "./asset/FieldAssetDefault";
import FieldMultipleAssetDefault from "./asset/FieldMultipleAssetDefault";
import FieldDynamicDocumentSchemaDefault from "./dynamicDocument/FieldDynamicDocumentSchemaDefault";
import FieldDynamicDocumentValuesDefault from "./dynamicDocument/FieldDynamicDocumentValuesDefault";
import FieldMeasureDefault from "./measure/FieldMeasureDefault";
import FieldPercentageDefault from "./percentage/FieldPercentageDefault";
import FieldDateOnlyDefault from "./dateOnly/FieldDateOnlyDefault";
import FieldDateRangeDefault from "./dateRange/FieldDateRangeDefault";
import FieldPhoneDefault from "./phone/FieldPhoneDefault";
import FieldVocabularyDefault from "./vocabulary/FieldVocabularyDefault";
import FieldVocabularyMultipleTags from "./vocabulary/FieldVocabularyMultipleTags";

/**
 * @file The registry of the input widgets: by component name for the default widget of a field
 * type (`Widgets`), and by field widget type hid (`WidgetsById`, the hids the api's core widget
 * types declare). A hid not listed here is an app-provided widget type.
 */

// {FieldType}{?SubfieldType}{InputWidgetName}
const Widgets: {[key: string]: any} = {
    FieldDefaultDefault: FieldStringDefault,
    FieldMultipleStringDefault,
    FieldMultipleEnumerationDefault: FieldMultipleEnumerationTags,
    FieldMultipleDefault,
    FieldDocumentDefault,
    FieldBooleanDefault,
    FieldReferenceDefault,
    FieldPasswordDefault,
    FieldSecretDefault,
    FieldSerialDefault,
    FieldEnumerationDefault,
    FieldBlockDefault,
    FieldNumberDefault,
    FieldDateDefault,
    FieldMultipleBlockDefault,
    FieldReferenceBackwardsDefault: FieldReferenceBackwardsDefault,
    FieldMultipleReferenceBackwardsDefault: FieldReferenceBackwardsDefault,
    FieldReferenceMultipleDefault: FieldReferenceMultipleDefault,
    FieldKeyValueDefault,
    FieldFilterDefault: FieldFilterChips,
    FieldUnknownDefault,
    FieldAssetDefault,
    FieldMultipleAssetDefault,
    FieldDynamicDocumentSchemaDefault,
    FieldDynamicDocumentValuesDefault,
    FieldMeasureDefault,
    FieldPercentageDefault,
    FieldDateOnlyDefault,
    FieldDateRangeDefault,
    FieldPhoneDefault,
    FieldVocabularyDefault,
    FieldMultipleVocabularyDefault: FieldVocabularyMultipleTags,
}

const WidgetsById: {[key: string]: any} = {
    // Field__string
    "FieldWidgetType.6278e30659d65733ff7a1588": FieldStringDefault,
    "FieldWidgetType.61b9e2a62bc24cb4aa9440e7": FieldStringMultiline,
    "FieldWidgetType.61e53d8783cb2a7fa58547c1": FieldStringMarkdown,
    "FieldWidgetType.67ce1a01b3f4e7a1c0d5e001": FieldStringIcon,
    "FieldWidgetType.67ce1a01b3f4e7a1c0d5e003": FieldStringColor,
    "FieldWidgetType.67ce1a01b3f4e7a1c0d5e005": FieldStringMachineName,
    "FieldWidgetType.6a27e00200000000000000d1": FieldStringFieldSelector,
    "FieldWidgetType.6af43532ca6cf70b30b86064": FieldMultipleFieldSelector,
    "FieldWidgetType.6b0854b8f25980e1e2bb0c0a": FieldStringWorkflowTriggerSelector,

    // Field__boolean
    "FieldWidgetType.6283ac35bbecd5dac8bf3451": FieldBooleanDefault,

    // Field__number
    "FieldWidgetType.6283914361f0340cb09d7211": FieldNumberDefault,
    "FieldWidgetType.621cf7c83fc2e63cc4912669": FieldNumberUnits,

    // Field__date
    "FieldWidgetType.6283acbbba9361e0e926aec4": FieldDateDefault,

    // Field__enumeration
    "FieldWidgetType.6283a9d5edb516b49bcc81df": FieldEnumerationDefault,
    "FieldWidgetType.61ee701cab7c017edfedf4b3": FieldMultipleEnumerationTags,
    
    //Field__reference
    "FieldWidgetType.627cb10a2f2a48156ea2b8ef": FieldReferenceDefault,
    "FieldWidgetType.67ce1a01b3f4e7a1c0d5f001": FieldReferenceValueSticky,
    "FieldWidgetType.61eeaa5692274c16cd0d386c": FieldReferenceViewForm,
    "FieldWidgetType.627b7a64b9b1274700e25f61": FieldReferenceUser,
    "FieldWidgetType.627bab1f64878d105933d282": FieldReferenceUser,

    "FieldWidgetType.63f32c2196873b87f976b832": FieldMultipleReferencesViewForm,

    //Field__referenceMultiple
    "FieldWidgetType.6283aff62eafe453b57be8a1": FieldReferenceMultipleDefault,
    "FieldWidgetType.6920eef100000000000000a1": FieldReferenceMultipleModal,

    //Field__referenceBackwards
    "FieldWidgetType.62bab7138aa7ae27d6c61e85": FieldReferenceBackwardsDefault,
    
    //Field__block
    "FieldWidgetType.6283aaf50e0a1e993854a6ce": FieldBlockDefault,
    "FieldWidgetType.6322d968b9ecb3ed40275b04": FieldMultipleBlockDefault,
    "FieldWidgetType.624beae471fce5a2835ae342": FieldBlockDropDown,
    "FieldWidgetType.636a30a1c7dcb77992d86976": FieldBlockButtonGroup,

    // Field__multiple
    "FieldWidgetType.6283a57bb7fe2f927f8d5d20": FieldMultipleDefault,
    "FieldWidgetType.6261197e2f798eafbac4d1d1": FieldMultipleOneLine,

    // Field__document
    "FieldWidgetType.6274fde3a131b5453395861c": FieldDocumentDefault,
    "FieldWidgetType.6356a01ae5d9fc744bfe07e0": FieldDocumentEmbedded,

    // Field__keyValue
    "FieldWidgetType.68123a01b3f4e7a1c0d6a001": FieldKeyValueDefault,
    "FieldWidgetType.6adbdc9282f4ab741b4cd837": FieldKeyValueBindings,

    // Field__filter
    "FieldWidgetType.68234a01b3f4e7a1c0d7f001": FieldFilterChips,

    // Field__asset
    // Field__dynamicDocumentSchema
    "FieldWidgetType.6a86b59529d959253aa7fa42": FieldDynamicDocumentSchemaDefault,

    // Field__dynamicDocumentValues
    "FieldWidgetType.6a86d6ffffe01840825e37ed": FieldDynamicDocumentValuesDefault,

    // Field__measure
    "FieldWidgetType.6a8d84ca7818a0e809781b25": FieldMeasureDefault,

    // Field__percentage
    "FieldWidgetType.6a8dfe2b95f86ef2632e99ca": FieldPercentageDefault,

    // Field__dateOnly
    "FieldWidgetType.6a8dff148e504814cdaf8cd3": FieldDateOnlyDefault,

    // Field__dateRange
    "FieldWidgetType.6b05efe76403450778306cc4": FieldDateRangeDefault,

    // Field__phone
    "FieldWidgetType.6a8dfff4932cf39a6be115f1": FieldPhoneDefault,

    // Field__vocabulary
    "FieldWidgetType.6a87d8c19bc876ae4968eaab": FieldVocabularyDefault,
    "FieldWidgetType.6a8d565f172c57ae04f62516": FieldVocabularyMultipleTags,

    "FieldWidgetType.6b0000000000000000000201": FieldAssetDefault,
    "FieldWidgetType.6b0000000000000000000203": FieldMultipleAssetDefault,

    // Field__serial
    "FieldWidgetType.628390bb633fb6d03ee8ab49": FieldSerialDefault,

    // Field__password
    "FieldWidgetType.6283af6f93ddb3e2ad0ba1f2": FieldPasswordDefault,

    // Field__secret
    "FieldWidgetType.6aeb3b4f5af8b14516276327": FieldSecretDefault,
    
}

export function getInputWidgetById (id: string): any | undefined {
    if (WidgetsById[id]) return WidgetsById[id];
}

export default Widgets;