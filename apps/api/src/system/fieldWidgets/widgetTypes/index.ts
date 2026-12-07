import type { IFieldWidgetType } from "../FieldWidgetType.js";
import InputDynamicDocumentSchemaDefault from "./dynamicDocument/InputDynamicDocumentSchemaDefault.js";
import DisplayDynamicDocumentSchemaDefault from "./dynamicDocument/DisplayDynamicDocumentSchemaDefault.js";
import DisplayDynamicDocumentValuesDefault from "./dynamicDocument/DisplayDynamicDocumentValuesDefault.js";
import DisplayVocabularyDefault from "./vocabulary/DisplayVocabularyDefault.js";
import InputDynamicDocumentValuesDefault from "./dynamicDocument/InputDynamicDocumentValuesDefault.js";
import InputMeasureDefault from "./measure/InputMeasureDefault.js";
import InputPercentageDefault from "./percentage/InputPercentageDefault.js";
import InputDateOnlyDefault from "./dateOnly/InputDateOnlyDefault.js";
import InputPhoneDefault from "./phone/InputPhoneDefault.js";
import DisplayPhoneDefault from "./phone/DisplayPhoneDefault.js";
import DisplayDateOnlyDefault from "./dateOnly/DisplayDateOnlyDefault.js";
import InputDateRangeDefault from "./dateRange/InputDateRangeDefault.js";
import DisplayDateRangeDefault from "./dateRange/DisplayDateRangeDefault.js";
import DisplayPercentageDefault from "./percentage/DisplayPercentageDefault.js";
import DisplayMeasureDefault from "./measure/DisplayMeasureDefault.js";
import InputVocabularyDefault from "./vocabulary/InputVocabularyDefault.js";
import InputVocabularyMultipleTags from "./vocabulary/InputVocabularyMultipleTags.js";
import DisplayVocabularyMultipleTags from "./vocabulary/DisplayVocabularyMultipleTags.js";
import DisplayAssetDefault from "./asset/DisplayAssetDefault.js";
import DisplayAssetImage from "./asset/DisplayAssetImage.js";
import DisplayAssetMultipleDefault from "./asset/DisplayAssetMultipleDefault.js";
import InputAssetMultipleDefault from "./asset/InputAssetMultipleDefault.js";
import InputAssetDefault from "./asset/InputAssetDefault.js";
import DisplayBlockContent from "./block/DisplayBlockContent.js";
import DisplayBlockDefault from "./block/DisplayBlockDefault.js";
import InputBlockButtonGroup from "./block/InputBlockButtonGroup.js";
import InputBlockDefault from "./block/InputBlockDefault.js";
import InputBlockMultipleDefault from "./block/InputBlockMultipleDefault.js";
import InputBlockMultipleDropDown from "./block/InputBlockMultipleDropDown.js";
import DisplayBooleanDefault from "./boolean/DisplayBooleanDefault.js";
import InputBooleanDefault from "./boolean/InputBooleanDefault.js";
import DisplayDateDefault from "./date/DisplayDateDefault.js";
import DisplayDateRelative from "./date/DisplayDateRelative.js";
import InputDateDefault from "./date/InputDateDefault.js";
import DisplayDocumentContent from "./document/DisplayDocumentContent.js";
import DisplayDocumentDefault from "./document/DisplayDocumentDefault.js";
import InputDocumentDefault from "./document/InputDocumentDefault.js";
import InputDocumentEmbedded from "./document/InputDocumentEmbedded.js";
import DisplayEnumerationDefault from "./enumeration/DisplayEnumerationDefault.js";
import DisplayEnumerationMultipleTags from "./enumeration/DisplayEnumerationMultipleTags.js";
import DisplayEnumerationTag from "./enumeration/DisplayEnumerationTag.js";
import InputEnumerationDefault from "./enumeration/InputEnumerationDefault.js";
import InputEnumerationMultipleTags from "./enumeration/InputEnumerationMultipleTags.js";
import DisplayMultipleDefault from "./multiple/DisplayMultipleDefault.js";
import DisplayMultipleText from "./multiple/DisplayMultipleText.js";
import InputMultipleDefault from "./multiple/InputMultipleDefault.js";
import InputMultipleOneLine from "./multiple/InputMultipleOneLine.js";
import DisplayNumberDefault from "./number/DisplayNumberDefault.js";
import DisplayNumberUnits from "./number/DisplayNumberUnits.js";
import InputNumberDefault from "./number/InputNumberDefault.js";
import InputNumberUnits from "./number/InputNumberUnits.js";
import DisplayPasswordDefault from "./password/DisplayPasswordDefault.js";
import InputPasswordDefault from "./password/InputPasswordDefault.js";
import DisplaySecretDefault from "./secret/DisplaySecretDefault.js";
import InputSecretDefault from "./secret/InputSecretDefault.js";
import DisplayReferenceDisplay from "./reference/DisplayReferenceContent.js";
import DisplayReferenceDefault from "./reference/DisplayReferenceDefault.js";
import DisplayReferenceText from "./reference/DisplayReferenceText.js";
import DisplayReferenceUser from "./reference/DisplayReferenceUser.js";
import DisplayReferenceUsers from "./reference/DisplayReferenceUsers.js";
import InputReferenceDefault from "./reference/InputReferenceDefault.js";
import InputReferenceMultipleViewForm from "./reference/InputReferencesViewForm.js";
import InputReferenceUser from "./reference/InputReferenceUser.js";
import InputReferenceUsers from "./reference/InputReferenceUsers.js";
import InputReferenceValueSticky from "./reference/InputReferenceValueSticky.js";
import InputReferenceViewForm from "./reference/InputReferenceViewForm.js";
import DisplayReferenceBackwardsDefault from "./referenceBackwards/DisplayReferenceBackwardsDefault.js";
import DisplayReferenceBackwardsText from "./referenceBackwards/DisplayReferenceBackwardsText.js";
import DisplayReferenceBackwardsContent from "./referenceBackwards/DisplayReferenceBackwardsContent.js";
import InputReferenceBackwardsDefault from "./referenceBackwards/InputReferenceBackwardsDefault.js";
import DisplayReferenceMultipleDefault from "./referenceMultiple/DisplayReferenceMultipleDefault.js";
import InputReferenceMultipleDefault from "./referenceMultiple/InputReferenceMultipleDefault.js";
import InputReferenceMultipleModal from "./referenceMultiple/InputReferenceMultipleModal.js";
import DisplaySerialDefault from "./serial/DisplaySerialDefault.js";
import InputSerialDefault from "./serial/InputSerialDefault.js";
import DisplayStringDefault from "./string/DisplayStringDefault.js";
import DisplayStringMarkdown from "./string/DisplayStringMarkdown.js";
import DisplayStringContentLink from "./string/DisplayStringContentLink.js";
import InputStringDefault from "./string/InputStringDefault.js";
import InputStringMarkdown from "./string/InputStringMarkdown.js";
import InputStringTextarea from "./string/InputStringTextarea.js";
import InputStringIcon from "./string/InputStringIcon.js";
import DisplayStringIcon from "./string/DisplayStringIcon.js";
import InputStringColor from "./string/InputStringColor.js";
import DisplayStringColor from "./string/DisplayStringColor.js";
import InputStringMachineName from "./string/InputStringMachineName.js";
import InputStringFieldSelector from "./string/InputStringFieldSelector.js";
import InputStringMultipleFieldSelector from "./string/InputStringMultipleFieldSelector.js";
import InputStringWorkflowTriggerSelector from "./string/InputStringWorkflowTriggerSelector.js";
import DisplayKeyValueDefault from "./keyValue/DisplayKeyValueDefault.js";
import InputKeyValueDefault from "./keyValue/InputKeyValueDefault.js";
import InputKeyValueBindings from "./keyValue/InputKeyValueBindings.js";
import InputFilterChips from "./filter/InputFilterChips.js";

/**
 * @file The field widget types the core ships: one input and one or more display widgets per field
 * type, plus further input widgets such as the bindings input for `keyValue` fields. The registry
 * (FieldWidgetTypeService) builds them once into in-memory collections; the web wires each hid to
 * its component in `components/fields/inputWidgets` / `displayWidgets`.
 */

const widgetList: Array<IFieldWidgetType> = [
    // string
    DisplayStringDefault,
    DisplayStringMarkdown,
    DisplayStringContentLink,
    DisplayStringIcon,
    DisplayStringColor,
    InputStringDefault,
    InputStringTextarea,
    InputStringMarkdown,
    InputStringIcon,
    InputStringColor,
    InputStringMachineName,
    InputStringFieldSelector,
    InputStringMultipleFieldSelector,
    InputStringWorkflowTriggerSelector,

    // serial
    DisplaySerialDefault,
    InputSerialDefault,

    // password
    DisplayPasswordDefault,
    InputPasswordDefault,

    // secret
    DisplaySecretDefault,
    InputSecretDefault,

    // number
    DisplayNumberDefault,
    DisplayNumberUnits,
    InputNumberDefault,
    InputNumberUnits,

    // boolean
    DisplayBooleanDefault,
    InputBooleanDefault,

    // Date,
    DisplayDateDefault,
    DisplayDateRelative,
    InputDateDefault,

    // document
    DisplayDocumentDefault,
    DisplayDocumentContent,
    InputDocumentDefault,
    InputDocumentEmbedded,

    // block
    DisplayBlockDefault,
    DisplayBlockContent,
    InputBlockDefault,
    InputBlockButtonGroup,
    InputBlockMultipleDefault,
    InputBlockMultipleDropDown, 
    
    // reference
    DisplayReferenceUser,
    DisplayReferenceUsers,
    DisplayReferenceDisplay,
    DisplayReferenceDefault,
    DisplayReferenceText,
    
    InputReferenceDefault,
    InputReferenceValueSticky,
    InputReferenceUser,
    InputReferenceUsers,
    InputReferenceViewForm,
    

    // Reference Backwards
    InputReferenceBackwardsDefault,
    DisplayReferenceBackwardsDefault,
    DisplayReferenceBackwardsText,
    DisplayReferenceBackwardsContent,

    // Reference Multiple
    DisplayReferenceMultipleDefault,
    InputReferenceMultipleDefault,
    InputReferenceMultipleModal,
    InputReferenceMultipleViewForm,

    // enumeration
    DisplayEnumerationDefault,
    DisplayEnumerationMultipleTags,
    DisplayEnumerationTag,
    InputEnumerationDefault,
    InputEnumerationMultipleTags,

    // multiple
    DisplayMultipleDefault,
    DisplayMultipleText,
    InputMultipleDefault,
    InputMultipleOneLine,

    // keyValue
    DisplayKeyValueDefault,
    InputKeyValueDefault,
    InputKeyValueBindings,

    // filter
    InputFilterChips,

    // asset
    DisplayAssetDefault,
    DisplayAssetImage,
    InputAssetDefault,
    DisplayAssetMultipleDefault,
    InputAssetMultipleDefault,

    // dynamic document
    InputDynamicDocumentSchemaDefault,
    InputDynamicDocumentValuesDefault,
    DisplayDynamicDocumentSchemaDefault,
    DisplayDynamicDocumentValuesDefault,

    // measure
    InputMeasureDefault,
    DisplayMeasureDefault,

    // percentage
    InputPercentageDefault,
    DisplayPercentageDefault,

    // dateOnly
    InputDateOnlyDefault,
    DisplayDateOnlyDefault,

    // dateRange
    InputDateRangeDefault,
    DisplayDateRangeDefault,

    // phone
    InputPhoneDefault,
    DisplayPhoneDefault,

    // vocabulary
    InputVocabularyDefault,
    InputVocabularyMultipleTags,
    DisplayVocabularyDefault,
    DisplayVocabularyMultipleTags,
];

export default widgetList;