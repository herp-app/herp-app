import type { CheckboxProps, SelectProps, TextFieldProps } from "@mui/material";
import type { IDataInputScope, IFieldsInputWidgetProps } from "herp-types";

type MuiPropsOmitKeys = "onChange" | "onFocus" | "onBlur" |  "value" | "required" | "helperText" | "error" | "required" | "id";
export type FormFieldPropsMixing = Omit<TextFieldProps, MuiPropsOmitKeys>
                                | Omit<SelectProps<string>, MuiPropsOmitKeys>
                                | Omit<CheckboxProps, MuiPropsOmitKeys>;

export interface IDataInputFieldOverride {
    /** Force the per-field DataInput on/off, overriding the form-level `allowDataInput` default. */
    allowDataInput?: boolean;
    /** Partial scope patch. Combined with the form-level scope according to `scopeMerge`. */
    scope?: IDataInputScope;
    /** How `scope` combines with the form-level scope (default `'merge'`). */
    scopeMerge?: 'replace' | 'merge';
}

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
    dataInputByPath?: Array<
        [
            RegExp,
            IDataInputFieldOverride,
        ]
    >;
}