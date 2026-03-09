import type { CheckboxProps, SelectProps, TextFieldProps } from "@mui/material";
import type { IFieldsInputWidgetProps } from "herp-types";

type MuiPropsOmitKeys = "onChange" | "onFocus" | "onBlur" |  "value" | "required" | "helperText" | "error" | "required" | "id";
export type FormFieldPropsMixing = Omit<TextFieldProps, MuiPropsOmitKeys>
                                | Omit<SelectProps<string>, MuiPropsOmitKeys>
                                | Omit<CheckboxProps, MuiPropsOmitKeys>;

export interface IFormOverrides {
    props?: {
        TextField?: Omit<TextFieldProps, MuiPropsOmitKeys>;
        SelectField?: Omit<SelectProps<string>, MuiPropsOmitKeys>;
        CheckBox?: Omit<CheckboxProps, MuiPropsOmitKeys>;
    };
    propsByPath?: Array<
        [
            RegExp,
            FormFieldPropsMixing,
        ]
    >;
    componentByPath?: Array<
        [
            RegExp,
            React.ComponentType<IFieldsInputWidgetProps<any>>,
        ]
    >;
}