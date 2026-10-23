import type { FieldPath, IValues } from "../general.js";
import type { FormFieldStates, IFormFieldState } from "../IForm.js";
import type { IField } from "../IFields.js";
import type { ISchema } from "../ISchema.js";
import { hasExpressions } from "herp-expressions";
import { schemaRunner } from "./schemaRunner.js";

/**
 * @file Builds the form state of one field — and, for documents, blocks and lists, of everything
 * below it — from the value it is opened with. Shared by the web form and the api's form
 * collaboration, so both seed a form the same way.
 *
 * Defaults: a field's default fills a value that is not there (undefined), never one that was
 * cleared on purpose (null) — a stored null shows empty and stays null on the next save instead of
 * turning back into the default. Every default except undefined, null and an empty text counts,
 * the falsy ones false and 0 included. An empty text ('') is never a default, whatever the field
 * type (a string included): a text that has to be filled is not filled by it, and an enumeration
 * or date seeded with it would be submitted and refused. A stored '' is a value and stays. A
 * container (document, block, list) still treats every other empty value as "not there" — the ''
 * placeholder a new list item is seeded with (the web's addValueToMultiple) must keep taking the
 * item's default.
 */

/**
 * True when a default value still carries an unresolved `{{…}}` expression —
 * either a bare string or an array of strings (e.g. a `multiple` field's
 * `["{{context(currentTenant:/currentTenant)}}"]`).
 *
 * Such defaults are meant to be resolved against the data context BEFORE the
 * form is seeded (see Form.tsx's create-mode branch, which pre-resolves them
 * into `initialValues`). When a field is absent from a LOADED record (edit
 * mode), the raw expression must NOT be injected as its value — it would be
 * submitted verbatim and the backend rejects it (e.g. a reference field can't
 * parse `{{…}}` as an ObjectId). Skipping it here leaves the optional field
 * empty, which is the correct edit-mode semantics.
 */
function isUnresolvedExpressionDefault(defaultValue: unknown): boolean {
    if (typeof defaultValue === "string") return hasExpressions(defaultValue);
    if (Array.isArray(defaultValue)) {
        return defaultValue.some((v) => typeof v === "string" && hasExpressions(v));
    }
    return false;
}

/**
 * The field's default, or undefined when it must not seed the form value: none set (undefined,
 * null), an empty text ('' — never a default, for any field type) or an unresolved expression.
 */
function usableDefault(field: IField): unknown | undefined {
    if (field.defaultValue === undefined || field.defaultValue === null || field.defaultValue === "") return undefined;
    if (isUnresolvedExpressionDefault(field.defaultValue)) return undefined;
    return field.defaultValue;
}

/**
 * The default a leaf field is seeded with when its value is not there. A falsy default (false, 0)
 * seeds like any other, an empty text never does; unresolved `{{…}}` defaults are resolved
 * upstream (create mode) and never seed the raw template (see usableDefault).
 */
function getDefaultValue(field: IField): unknown | undefined {
    const defaultValue = usableDefault(field);
    // numbers with string as default like {{index()}} should be ignored
    if (field.fieldType === "number" && typeof defaultValue === "string") {
        return undefined;
    }
    return defaultValue;
}

export type GenerateFieldStateConfig = {
    showErrors?: boolean;
};

type Props = {
    field: IField;
    value?: unknown;
    path: FieldPath;
    renderedFieldsStates: FormFieldStates;
    schemaPath?: FieldPath;
    fieldName?: string;
    excluded?: boolean;
    config?: GenerateFieldStateConfig;
};

/**
 * The stable id of a document / block item (`multiple` with `stableItemIds`) rides along as a
 * state of its own at `<item path>._hid`: the form saves only what has a state, and the id has
 * to survive an edit, a reorder and a removal like every other value of the item. It has no
 * field behind it (validation skips it) and no widget renders it.
 */
function registerItemHid(value: unknown, field: IField, fieldPath: FieldPath, schemaPath: FieldPath, renderedFieldsStates: FormFieldStates): void {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return;
    const hid = (value as { _hid?: unknown })._hid;
    if (typeof hid !== "string" || hid.length === 0) return;
    const path = [...fieldPath, "_hid"];
    renderedFieldsStates[path.join(".")] = {
        changed: false,
        edits: [],
        focus: [],
        error: "",
        errorShow: false,
        initialValue: hid,
        value: hid,
        touched: false,
        _hid: field._hid,
        path,
        schemaPath: [...schemaPath, "_hid"],
        excluded: false,
    } as IFormFieldState;
}

/**
* Generates a state object for one field for the formState
*
* @param {Props} props
*/
const generateFieldState = (props: Props) => {
   const {field, value, path, fieldName, renderedFieldsStates, excluded, config} = props;
   const fieldPath = [...path, ...(fieldName ? [fieldName] : [])];
   const schemaPath = props.schemaPath ? [...props.schemaPath, ...(fieldName ? [fieldName] : [])] : fieldPath;

   switch (field.fieldType) {
       case "document":
            if (field.fields) {
                const fieldValue = {
                    changed: false,
                    edits: [],
                    focus: [],
                    error: "",
                    errorShow: config?.showErrors ?? false,
                    initialValue: {},
                    // A document cleared on purpose (null) stays null; only a missing one takes the default.
                    value: value ? value : value === null ? null : usableDefault(field) ?? value,
                    touched: false,
                    _hid: field._hid,
                    path: fieldPath,
                    schemaPath: schemaPath,
                    excluded: true,
                } as IFormFieldState;
                renderedFieldsStates[fieldPath.join(".")] = fieldValue;
                registerItemHid(value, field, fieldPath, schemaPath, renderedFieldsStates);

                schemaRunner({
                    schema: field.fields as ISchema,
                    values: value ? value as IValues : {} as IValues,
                    path: fieldPath,
                    schemaPath: [...schemaPath, "fields"],
                    renderedFieldsStates,
                    excludeFields: excluded,
                    config,
                });
            }
        break;

       case "block":
           if (field.fields) {
               const blockSchema = field.fields as ISchema;
               // Skip schema-system keys when inferring the selected variant.
               // `Schema` auto-adds `_hid` (and `type` is set by some collections)
               // to every sub-schema, so they end up in `blockSchema`. The persisted
               // value also carries `_hid`, which would otherwise be picked as the
               // variant ahead of the real payload key.
               const RESERVED_BLOCK_KEYS = new Set(['_hid', 'type']);
               // A block cleared on purpose (null) selects no branch; only a missing one takes the default.
               const selectedBlock: string | undefined = value && typeof value === "object"
                   ? Object.keys(value).find(key => !RESERVED_BLOCK_KEYS.has(key) && blockSchema[key] !== undefined)
                   : value === null ? undefined : usableDefault(field) as string | undefined;
               const fieldValue = {
                   changed: false,
                   edits: [],
                   focus: [],
                   error: "",
                   errorShow: false,
                   initialValue: {},
                   value: selectedBlock,
                   touched: false,
                   _hid: field._hid,
                   path: fieldPath,
                   schemaPath: schemaPath,
                   excluded: excluded ? excluded : false,
               } as IFormFieldState;
               renderedFieldsStates[fieldPath.join(".")] = fieldValue;
               registerItemHid(value, field, fieldPath, schemaPath, renderedFieldsStates);

               // Build excluded block schema (all blocks except selected)
               const excludedSchema: ISchema = {};
               for (const key of Object.keys(blockSchema)) {
                   if (key !== selectedBlock) {
                       excludedSchema[key] = blockSchema[key];
                   }
               }

               // Go through all excluded fields
               schemaRunner({
                   schema: selectedBlock ? excludedSchema : blockSchema,
                   values: value ? value as IValues : {} as IValues,
                   path: fieldPath,
                   schemaPath: [...schemaPath, "fields"],
                   renderedFieldsStates,
                   excludeFields: true,
                   config,
               });

               // Go through all fields that are selected
               if (selectedBlock) {
                   const selectedSchema: ISchema = {};
                   if (blockSchema[selectedBlock]) {
                       selectedSchema[selectedBlock] = blockSchema[selectedBlock];
                   }

                   schemaRunner({
                       schema: selectedSchema,
                       values: value ? value as IValues : {} as IValues,
                       path: fieldPath,
                       schemaPath: [...schemaPath, "fields"],
                       renderedFieldsStates,
                       config,
                   });
               }
           }
           break;

       case "multiple":
           if (field.items) {
               const fieldValue = {
                   changed: false,
                   edits: [],
                   focus: [],
                   error: "",
                   errorShow: false,
                   initialValue: value ? value : [],
                   // A list cleared on purpose (null) shows empty; only a missing one takes the default.
                   value: value ? value : value === null ? [] : usableDefault(field) ?? [],
                   touched: false,
                   _hid: field._hid,
                   path: fieldPath,
                   schemaPath,
                   excluded: excluded ? excluded : false,
               } as IFormFieldState;
               renderedFieldsStates[fieldPath.join(".")] = fieldValue;

               const multipleValues = value;
               if (value && Array.isArray(multipleValues)) {
                   multipleValues.forEach((singleValue, index) => {
                       generateFieldState({
                            field: field.items as IField,
                            value: singleValue,
                            path: [...fieldPath, index.toString()],
                            schemaPath: [...schemaPath, "items"],
                            renderedFieldsStates,
                            config,
                            excluded,
                       });
                   });
               }


           }
           break;

       default:
           // A leaf takes its default only when its value is not there — an explicit null stays.
           const defaultFieldValue = {
               changed: false,
               edits: [],
               focus: [],
               error: "",
               errorShow: false,
               initialValue: value,
               value: value !== undefined ? value : getDefaultValue(field),
               touched: false,
               _hid: field._hid,
               path: fieldPath,
               schemaPath,
               excluded: excluded ? excluded : false,
           } as IFormFieldState;
           renderedFieldsStates[fieldPath.join(".")] = defaultFieldValue;
   }
}

export {
    generateFieldState
};
