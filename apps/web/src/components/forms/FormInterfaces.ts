import type { CheckboxProps, SelectProps, TextFieldProps } from "@mui/material";
import type { IDataInputScope, IFieldsInputWidgetProps, IFormState } from "herp-types";

/**
 * Web-side extension of the shared `IFormState["formConfiguration"]`
 * (herp-types) with flags only the client's form pipeline consumes.
 *
 * `emitInvalidValues` — designer-style forms (e.g. the workflow node config
 * sidebar) opt in to receiving currently-invalid field values in the
 * onChange payload. By default FormAction drops errored fields, which is
 * destructive for consumers with replace semantics: the previously valid
 * stored value would be deleted the moment a field enters an error state.
 */
export type IFormConfiguration = IFormState["formConfiguration"] & {
    emitInvalidValues?: boolean;
};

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