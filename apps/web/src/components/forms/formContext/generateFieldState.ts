import { IValues } from "../../../app/IApp";
import { IField } from "../../fields/IFields";
import { ISchema } from "../../fields/ISchema";
import { FieldPath } from "../../menus/IMenu";
import { FormFieldStates, IFormFieldState, IFormState } from "../IForm";
import { schemaRunner } from "./schemaRunner";
import * as _ from "lodash";

function getDefaultValue(field: IField): unknown | undefined {

    if (field.defaultValue) {
        // numbers with string as default like %index()% should be ignored
        if (field.fieldType === "number") {
            if (typeof field.defaultValue === "string") {
                return undefined;
            }
        }

        return field.defaultValue;
    }
}

type Props = {
    field: IField;
    value?: unknown;
    path: FieldPath; 
    renderedFieldsStates: FormFieldStates; 
    schemaPath?: FieldPath; 
    fieldName?: string;
    excluded?: boolean;
    formConfiguration: IFormState["formConfiguration"];
};

/**
* Generates a state object for one field for the formState
*
* @param {{field: IField, value?: unknown, path: FieldPath, renderedFieldsStates: FormFieldStates, schemaPath?: FieldPath, fieldName?: string}} props
*/
const generateFieldState = (props: Props) => {
   const {field, value, path, fieldName, renderedFieldsStates, excluded, formConfiguration} = props;
   const fieldPath = [...path, ...(fieldName ? [fieldName] : [])];
   const schemaPath = props.schemaPath ? [...props.schemaPath, ...(fieldName ? [fieldName] : [])] : fieldPath;

   switch (field.fieldType) {
       case "document":
            if (field.fields) {
                const fieldValue: IFormFieldState = {
                    changed: false,
                    edits: [],
                    focus: [],
                    error: "",
                    errorShow: formConfiguration.showErrors !== undefined ? formConfiguration.showErrors : false,
                    initialValue: {},
                    value: value ? value : field.defaultValue ? field.defaultValue : value,
                    touched: false,
                    hid: field._hid,
                    path: fieldPath,
                    schemaPath: schemaPath,
                    excluded: true,
                    field,
                }
                renderedFieldsStates[fieldPath.join(".")] = fieldValue;

                schemaRunner({
                    schema: field.fields as ISchema, 
                    values: value ? value as IValues : {} as IValues, 
                    path: fieldPath, 
                    schemaPath: [...schemaPath, "fields"],
                    renderedFieldsStates,
                    excludeFields: excluded,
                    formConfiguration,
                });
            }
        break;  

       case "block":
           if (field.fields) {
               const selectedBlock: string | undefined = value && typeof value === "object" ? Object.keys(value).filter(item => !item.startsWith("_"))[0] : field.defaultValue ? field.defaultValue as string : undefined;
               const fieldValue: IFormFieldState = {
                   changed: false,
                   edits: [],
                   focus: [],
                   error: "",
                   errorShow: false,
                   initialValue: {},
                   value: selectedBlock,
                   touched: false,
                   hid: field._hid,
                   path: fieldPath,
                   schemaPath: schemaPath,
                   excluded: excluded ? excluded : false,
                   field,
               }
               renderedFieldsStates[fieldPath.join(".")] = fieldValue;
               
               const blockSchema = field.fields as ISchema;

               // Go through all excluded fields
               schemaRunner({
                   schema: selectedBlock ? _.omit(blockSchema, [selectedBlock]) : blockSchema, 
                   values: value ? value as IValues : {} as IValues, 
                   path: fieldPath, 
                   schemaPath: [...schemaPath, "fields"],
                   renderedFieldsStates,
                   excludeFields: true,
                   formConfiguration,
               });

               // Go through all fields that are elected
               if (selectedBlock) {
                   schemaRunner({
                       schema: selectedBlock ? _.pick(blockSchema, [selectedBlock]) : blockSchema, 
                       values: value ? value as IValues : {} as IValues, 
                       path: fieldPath, 
                       schemaPath: [...schemaPath, "fields"],
                       renderedFieldsStates,
                       formConfiguration,
                   });
               }
           }
           break;

       case "multiple":
           if (field.items) {
               const fieldValue: IFormFieldState = {
                   changed: false,
                   edits: [],
                   focus: [],
                   error: "",
                   errorShow: false,
                   initialValue: value ? value : [],
                   value: value ? value : field.defaultValue ? field.defaultValue : [],
                   touched: false,
                   hid: field._hid,
                   path: fieldPath,
                   schemaPath,
                   excluded: excluded ? excluded : false,
                   field,
               }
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
                            formConfiguration,
                            excluded,
                       });
                   });
               }


           }
           break;

       default:
           // handle all default values
           const fieldValue: IFormFieldState = {
               changed: false,
               edits: [],
               focus: [],
               error: "",
               errorShow: false,
               initialValue: value,
               value: value !== undefined && value !== null ? value : field.defaultValue !== undefined ? getDefaultValue(field) : value,
               touched: false,
               hid: field._hid,
               path: fieldPath,
               schemaPath,
               excluded: excluded ? excluded : false,
               field,
           }
           renderedFieldsStates[fieldPath.join(".")] = fieldValue;
   }
}

export {
    generateFieldState
};