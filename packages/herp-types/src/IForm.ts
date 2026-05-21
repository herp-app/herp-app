import type { ExpressionType } from "herp-expressions";
import type { FieldPath, HerpId, IValues } from "./general.js";
import type { IUser } from "./IUser.js";
import type { LayoutField } from "./ILayout.js";
import type { ISchema } from "./ISchema.js";
import type { IEntity } from "./IEntity.js";


export interface IDataInputScope {
    contextKeys?: RegExp[];
    excludeContextKeys?: RegExp[];
    pillTypes?: ExpressionType[];
    referenceType?: string;
}


export interface IFormEditor {
    userId: HerpId,
}



export interface IForm extends IValues {
    _hid: HerpId;
    type: "form";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    entity: IEntity;
    layouts?: LayoutField;
}

export enum FormValidationModes {
    edit = "edit",
    create = "create",
    search = "search",
}


export interface IFormStateError {
    path: FieldPath;
    message: string;
}



export interface IFormState {
    liveChanges: Array<{
        user: HerpId;
        path: FieldPath;
        value: unknown;
        time: Date;
    }>;
    presence: Array<{
        user: IUser;
    }>;
    collaborators: Array<{
        user: IUser;
    }>;
    user: IUser;
    name: string;
    _hid: HerpId;
    layouts?: LayoutField;
    renderedFields: FormFieldStates;
    initialValues: IValues;
    schema: ISchema;
    schemaComplete: ISchema;
    debug: boolean;
    collaborationId?: string;
    formConfiguration: {
        mode: FormValidationModes;
        allowDataInput?: boolean;
        dataInputScope?: IDataInputScope;
        showErrors?: boolean;
        validateOnLoad?: boolean;
    }
}

export interface IFormFieldState {
    _hid: HerpId; // id of the field
    initialValue: unknown; // initial loaded value
    value: unknown; // actual value of the field
    touched: boolean; // holds information if the user focused the field
    changed: boolean; // holds information if the field is changed via the form.
    error: string | null; // contains a string with the message of the last validation error
    errorShow: boolean; // contains the information if the error should be shown. Will switch to true on change event or through form submit
    edits: Array<IFormEditor>;
    focus: Array<IFormEditor>;
    path: FieldPath; // the field path inside the data tree
    schemaPath: FieldPath; // the field path inside the schema (schema has no arrays)
    excluded: boolean; // flags the 
}

export type FormFieldStates = {[key: string]: IFormFieldState}

export interface IFormFieldsLayerState {
    fields: {[keys: string]: IFormFieldState};
}
