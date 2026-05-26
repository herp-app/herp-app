import type { FieldPath, IValues } from "../general.js";
import type { FormFieldStates, IFormFieldState } from "../IForm.js";
import type { IField } from "../IFields.js";
import type { ISchema } from "../ISchema.js";
import { schemaRunner } from "./schemaRunner.js";

function getDefaultValue(field: IField): unknown | undefined {

    if (field.defaultValue) {
        // numbers with string as default like {{index()}} should be ignored
        if (field.fieldType === "number") {
            if (typeof field.defaultValue === "string") {
                return undefined;
            }
        }

        return field.defaultValue;
    }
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
                    value: value ? value : field.defaultValue ? field.defaultValue : value,
                    touched: false,
                    _hid: field._hid,
                    path: fieldPath,
                    schemaPath: schemaPath,
                    excluded: true,
                } as IFormFieldState;
                renderedFieldsStates[fieldPath.join(".")] = fieldValue;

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
               const selectedBlock: string | undefined = value && typeof value === "object"
                   ? Object.keys(value).find(key => !RESERVED_BLOCK_KEYS.has(key) && blockSchema[key] !== undefined)
                   : field.defaultValue ? field.defaultValue as string : undefined;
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
                   value: value ? value : field.defaultValue ? field.defaultValue : [],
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
           // handle all default values
           const defaultFieldValue = {
               changed: false,
               edits: [],
               focus: [],
               error: "",
               errorShow: false,
               initialValue: value,
               value: value !== undefined && value !== null ? value : field.defaultValue !== undefined ? getDefaultValue(field) : value,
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
