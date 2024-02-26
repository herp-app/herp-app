import { HerpId, IValues } from '../../app/IApp';
import { IFormFieldState, IFormOverrides, IFormState } from '../forms/IForm';
import { FieldPath } from '../menus/IMenu';
import { IFieldMultiple } from './types/IFieldMultiple';

export interface IFieldWidget<C extends IValues = IValues> extends IValues {
    _hid: HerpId;
    widgetType: string;
    type: "fieldWidget";
    bundle: string;
    name: string;
    label: string;
    configuration: C;
}

export interface IField<Options = IFieldOptions> extends IValues {
    type: "field";
    fieldType: string;
    bundle: string;
    name: string;
    label: string;
    optional?: boolean;
    description?: string;
    protected?: boolean;
    defaultValue?: unknown;
    forbidden?: boolean;
    options?: Options;
    defaultInputWidget?: IFieldWidget;
    defaultDisplayWidget?: IFieldWidget;
    unique?: boolean;
}

export interface IFieldOptions extends IValues {
    prefix?: string;
    suffix?: string;
    disabled?: boolean;
}

export interface IFieldsInputWidgetProps<V, F extends IField = IField, C extends IValues = IValues> extends IFormFieldState {
    classes?: any;
    id: HerpId;
    field: F;
    multiple?: IFieldMultiple;
    value: V | null;
    initialValue: V | null;
    path: FieldPath;
    onChange: (value: V | null | unknown, path?: FieldPath) => void;
    onBlur: (value: V | null | unknown, path?: FieldPath) => void;
    onFocus: () => void;
    focusingUsers?: IFormFieldState["focus"];
    editedUsers?: IFormFieldState["edits"];
    widget: C;
    formConfiguration: IFormState["formConfiguration"];
    overrides?: IFormOverrides;
    updating?: boolean;
}

export interface IFieldsDisplayDefaultConfiguration extends IValues {
    hideLabel?: boolean;
    hideItemLabels?: boolean;
}

export interface IFieldsDisplayWidgetProps<V, F extends IField = IField, C extends IValues = IValues, D extends IFieldsDisplayDefaultConfiguration = IFieldsDisplayDefaultConfiguration> {
    widget?: C;
    display: D;
    classes?: any;
    value: V;
    field: F;
}

export type FieldDisplayVariant = "default" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "body1" | "subtitle1" | "subtitle2" | "caption" | "overline";