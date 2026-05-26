import type { IFieldMultiple, IFieldReferenceBackwards, IFieldsInputWidgetProps, IFieldWidget } from "herp-types";
import type { IFieldReferenceBackwardsViewFormConfiguration } from "./FieldReferenceBackwardsViewForm";
import { useFormConfiguration } from "../../../../forms/formContext/FormContext";
import FieldReferenceBackwardsSearchMultipleSelect from "./FieldReferenceBackwardsSearchMultipleSelect";
import FieldReferenceBackwardsViewForm from "./FieldReferenceBackwardsViewForm";


function FieldReferenceBackwardsDefault(props: IFieldsInputWidgetProps<string | Array<string>, IFieldReferenceBackwards | IFieldMultiple<IFieldReferenceBackwards>, IFieldWidget<IFieldReferenceBackwardsViewFormConfiguration>>) {
    const { mode } = useFormConfiguration();

    if (mode === "search") {
        return <FieldReferenceBackwardsSearchMultipleSelect {...props} />
    }

    return <FieldReferenceBackwardsViewForm {...props} />;
}

export default FieldReferenceBackwardsDefault;