import { useFormState } from "../../../../forms/formContext/FormContext";
import { IFieldsInputWidgetProps, IFieldWidget } from "../../../IFields";
import { IFieldMultiple } from "../../../types/IFieldMultiple";
import { IFieldReferenceBackwards } from "../../../types/IFieldReferenceBackwards";
import FieldReferenceBackwardsSearchMultipleSelect from "./FieldReferenceBackwardsSearchMultipleSelect";
import FieldReferenceBackwardsViewForm, { IFieldReferenceBackwardsViewFormConfiguration } from "./FieldReferenceBackwardsViewForm";


function FieldReferenceBackwardsDefault(props: IFieldsInputWidgetProps<string | Array<string>, IFieldReferenceBackwards | IFieldMultiple<IFieldReferenceBackwards>, IFieldWidget<IFieldReferenceBackwardsViewFormConfiguration>>) {
    const {formConfiguration: {mode}} = useFormState();

    if (mode === "search") {
        return <FieldReferenceBackwardsSearchMultipleSelect {...props} />
    }

    return <FieldReferenceBackwardsViewForm {...props} />;
}

export default FieldReferenceBackwardsDefault;