import type { ExpressionType } from "herp-expressions";
import type { FieldPath, HerpId, IValues } from "./general.js";
import type { IPresentUser, IUser } from "./IUser.js";
import type { IFormCollaborator } from "./IFormCollaboration.js";
import type { LayoutField } from "./ILayout.js";
import type { ISchema } from "./ISchema.js";
import type { IEntity } from "./IEntity.js";
import type { IMenu } from "./IMenu.js";
import type { FieldDesignMode, LabelPlacement } from "./IFields.js";

/**
 * @file Shared form contracts: the form configuration document (entity, layouts, header actions,
 * host-level presentation defaults), the collaborative form state and the per-field state.
 */


export interface IDataInputScope {
    contextKeys?: RegExp[];
    excludeContextKeys?: RegExp[];
    pillTypes?: ExpressionType[];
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
    /** Optional herp-expression template overriding the rendered section
     *  header title. Resolved against the `formValues` context. Falls back to
     *  `label` when empty/unset. */
    headerTitle?: string;
    /** Form-level default field-design (box) mode for every field of this form.
     *  A slot's or placement's `fieldDesign` overrides it; unset resolves to
     *  `'boxWhenLabeled'`. */
    defaultFieldDesign?: FieldDesignMode;
    /** Form-level default label placement. A slot's or placement's
     *  `labelPlacement` and a widget instance/type setting win; unset falls back
     *  to `DEFAULT_LABEL_PLACEMENT`. */
    defaultLabelPlacement?: LabelPlacement;
    entity: IEntity;
    layouts?: LayoutField;
    /** Custom navigation actions shown in the section header (references to
     *  Menu documents, populated by the form resolver). */
    actions?: Array<IMenu>;
    /** Ordered token list controlling header-action order and built-in
     *  visibility. Tokens are "save", "saveBack" or a Menu hid. A missing
     *  "save"/"saveBack" token hides that built-in button. Undefined ⇒ default
     *  ["save", "saveBack", ...action hids]. */
    actionLayout?: string[];
    /** Extra context keys this form declares, bundled under the `hostContext`
     *  data context (e.g. a `duplicate` boolean a workflow flips). Each entry is
     *  a field definition; the picker offers them and the runtime resolves them
     *  (absent ⇒ undefined). Filled by workflows/apps. */
    contextSchema?: ISchema;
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
        user: IPresentUser;
    }>;
    collaborators: Array<IFormCollaborator>;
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
    changed: boolean; // true once the field was changed via the form; sticky until the next seed (dirty = changed, not excluded and value differs from initialValue)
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
