import { IFieldWidgetType } from "../FieldWidgetType";
import DisplayBlockContent from "./block/DisplayBlockContent";
import DisplayBlockDefault from "./block/DisplayBlockDefault";
import InputBlockButtonGroup from "./block/InputBlockButtonGroup";
import InputBlockDefault from "./block/InputBlockDefault";
import InputBlockMultipleDefault from "./block/InputBlockMultipleDefault";
import InputBlockMultipleDropDown from "./block/InputBlockMultipleDropDown";
import DisplayBooleanDefault from "./boolean/DisplayBooleanDefault";
import InputBooleanDefault from "./boolean/InputBooleanDefault";
import DisplayDateDefault from "./date/DisplayDateDefault";
import InputDateDefault from "./date/InputDateDefault";
import DisplayDocumentContent from "./document/DisplayDocumentContent";
import DisplayDocumentDefault from "./document/DisplayDocumentDefault";
import InputDocumentDefault from "./document/InputDocumentDefault";
import InputDocumentEmbedded from "./document/InputDocumentEmbedded";
import DisplayEnumerationDefault from "./enumeration/DisplayEnumerationDefault";
import DisplayEnumerationMultipleTags from "./enumeration/DisplayEnumerationMultipleTags";
import InputEnumerationDefault from "./enumeration/InputEnumerationDefault";
import InputEnumerationMultipleTags from "./enumeration/InputEnumerationMultipleTags";
import DisplayMultipleDefault from "./multiple/DisplayMultipleDefault";
import InputMultipleDefault from "./multiple/InputMultipleDefault";
import InputMultipleOneLine from "./multiple/InputMultipleOneLine";
import DisplayNumberDefault from "./number/DisplayNumberDefault";
import DisplayNumberUnits from "./number/DisplayNumberUnits";
import InputNumberDefault from "./number/InputNumberDefault";
import InputNumberUnits from "./number/InputNumberUnits";
import DisplayPasswordDefault from "./password/DisplayPasswordDefault";
import InputPasswordDefault from "./password/InputPasswordDefault";
import DisplayReferenceDisplay from "./reference/DisplayReferenceContent";
import DisplayReferenceDefault from "./reference/DisplayReferenceDefault";
import DisplayReferenceUser from "./reference/DisplayReferenceUser";
import DisplayReferenceUsers from "./reference/DisplayReferenceUsers";
import InputReferenceDefault from "./reference/InputReferenceDefault";
import InputReferenceMultipleViewForm from "./reference/InputReferencesViewForm";
import InputReferenceUser from "./reference/InputReferenceUser";
import InputReferenceUsers from "./reference/InputReferenceUsers";
import InputReferenceViewForm from "./reference/InputReferenceViewForm";
import DisplayReferenceBackwardsDefault from "./referenceBackwards/DisplayReferenceBackwardsDefault";
import InputReferenceBackwardsDefault from "./referenceBackwards/InputReferenceBackwardsDefault";
import DisplayReferenceMultipleDefault from "./referenceMultiple/DisplayReferenceMultipleDefault";
import InputReferenceMultipleDefault from "./referenceMultiple/InputReferenceMultipleDefault";
import DisplaySerialDefault from "./serial/DisplaySerialDefault";
import InputSerialDefault from "./serial/InputSerialDefault";
import DisplayStringDefault from "./string/DisplayStringDefault";
import DisplayStringMarkdown from "./string/DisplayStringMarkdown";
import InputStringDefault from "./string/InputStringDefault";
import InputStringMarkdown from "./string/InputStringMarkdown";
import InputStringTextarea from "./string/InputStringTextarea";

const widgetList: Array<IFieldWidgetType> = [
    // string
    DisplayStringDefault,
    DisplayStringMarkdown,
    InputStringDefault,
    InputStringTextarea,
    InputStringMarkdown,

    // serial
    DisplaySerialDefault,
    InputSerialDefault,

    // password
    DisplayPasswordDefault,
    InputPasswordDefault,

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
    
    InputReferenceDefault,
    InputReferenceUser,
    InputReferenceUsers,
    InputReferenceViewForm,
    

    // Reference Backwards
    InputReferenceBackwardsDefault,
    DisplayReferenceBackwardsDefault,

    // Reference Multiple
    DisplayReferenceMultipleDefault,
    InputReferenceMultipleDefault,
    InputReferenceMultipleViewForm,

    // enumeration
    DisplayEnumerationDefault,
    DisplayEnumerationMultipleTags,
    InputEnumerationDefault,
    InputEnumerationMultipleTags,

    // multiple
    DisplayMultipleDefault,
    InputMultipleDefault,
    InputMultipleOneLine,
];

export default widgetList;