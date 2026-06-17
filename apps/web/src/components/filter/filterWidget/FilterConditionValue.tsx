import type { IDataInputScope, IField, ISchema, IValues } from "herp-types";
import type { FormActionRef } from "../../forms/FormAction";
import { memo, useCallback, useMemo, useRef } from "react";
import { Box } from "@mui/system";
import Form from "../../forms/Form";
import { FormValidationModes } from "herp-types";

type Props = {
    field: IField;
    value: unknown;
    onChange: (value: unknown) => void;
    allowDataInput?: boolean;
    dataInputScope?: IDataInputScope;
};

/**
 * Renders the value input for a single filter condition.
 * Uses a mini Form with a single field for full widget compatibility
 * (Reference, Multiple, Enumeration, etc. all work out of the box).
 */
const FilterConditionValue = memo(function FilterConditionValue({field, value, onChange, allowDataInput, dataInputScope}: Props) {
    const actionRef = useRef<FormActionRef>(null);
    const schema: ISchema = useMemo(() => ({
        value: {
            ...field,
            name: "value",
            label: field.label ?? "Value",
            optional: true,
        }
    }), [field]);

    const values: IValues = useMemo(() => ({
        _hid: "",
        value,
    }), [value]);

    const handleChange = useCallback((formValues: IValues) => {
        onChange(formValues.value);
    }, [onChange]);

    // Key forces remount when field type or structure changes
    const formKey = `${field._hid}-${field.fieldType}-${field.name}`;

    return <Box sx={{"& .MuiFormControl-marginNormal": {marginTop: 0, marginBottom: 0}}}>
    <Form
        key={formKey}
        hid="filterConditionValue"
        name="filterConditionValue"
        schema={schema}
        values={values}
        actionRef={actionRef}
        onChange={handleChange}
        configuration={{mode: FormValidationModes.search}}
        allowDataInput={allowDataInput}
        dataInputScope={dataInputScope}
        overrides={{
            props: {
                TextField: {
                    variant: "outlined",
                    label: undefined,
                    size: "small",
                    margin: "none",
                },
                SelectField: {
                    variant: "outlined",
                    label: undefined,
                    size: "small",
                    margin: "none",
                },
            }
        }}
    />
    </Box>;
});

export default FilterConditionValue;
