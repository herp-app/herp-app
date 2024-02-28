import { isEqual } from "lodash";
import { IField } from "../components/fields/IFields";
import { ISchema } from "../components/fields/ISchema";
import { IFieldEnumeration } from "../components/fields/types/IFieldEnumeration";
import { FieldPath } from "../components/menus/IMenu";
import { isOfType } from "./helper";
import { IFieldReference } from "../components/fields/types/IFieldReference";
import { IFieldDocument } from "../components/fields/types/IFieldDocuments";
import { IFieldBlock } from "../components/fields/types/IFieldBlock";
import { IFieldMultiple } from "../components/fields/types/IFieldMultiple";
import { IFieldHid } from "../components/fields/types/IFieldHid";



export function eachFieldDeep (schema: ISchema, adjuster: (path: FieldPath, fieldName: string, field: IField, schemaPath: FieldPath ) => void) {

        const runner = (schemaInRun: ISchema, chain: FieldPath, schemaChain: FieldPath, addField: boolean = true) => {
            for (const [fieldName, field] of Object.entries(schemaInRun)) {
                if (addField) {
                    adjuster([...chain, fieldName], fieldName, field, [...schemaChain, fieldName]);
                }
                
                if (field.hasOwnProperty("fields")) {
                    runner(field.fields as ISchema, addField ? [...chain, fieldName] : chain, addField ? [...schemaChain, fieldName, "fields"] : [...schemaChain, "fields"]);
                }

                if (field.hasOwnProperty("items")) {
                        runner({items: field.items} as ISchema, addField ? [...chain, fieldName] : chain, addField ? [...schemaChain, fieldName, "items"] : schemaChain, false);
                }
            }
        };
    
        runner(schema, [], []);
}

export function isDataCompatible(source: ISchema | IField, target: ISchema | IField): boolean {
    let sourceSchema: ISchema;
    if (isOfType<IField>(source, "type", "field")) {
        sourceSchema = {field: source};
    } else {
        sourceSchema = source;
    }

    let targetSchema: ISchema;
    if (isOfType<IField>(target, "type", "field")) {
        targetSchema = {field: target};
    } else {
        targetSchema = target;
    }

    const schemaCompare = (sourceS: ISchema, targetS: ISchema): boolean => {
        let identical = true;
        Object.entries(sourceS).forEach(([fieldName, field]) => {
            if (!targetS[fieldName]) {
                identical = false;
            }

            if (!fieldCompare(field, targetS[fieldName])) {
                identical = false;
            }
        });

        return identical;
    }

    const fieldCompare = (sourceField: IField, targetField: IField): boolean => {
        switch (targetField.fieldType) {
            case "document":
                return isOfType<IFieldDocument>(sourceField, "fieldType", "document") && isOfType<IFieldDocument>(targetField, "fieldType", "document")  && schemaCompare(sourceField.fields, targetField.fields);
            case "block":
                return isOfType<IFieldBlock>(sourceField, "fieldType", "block") && isOfType<IFieldBlock>(targetField, "fieldType", "block")  && schemaCompare(sourceField.fields, targetField.fields);
            case "string":
                return ["string", "boolean", "date", "enumeration", "number", "password", "serial"].includes(sourceField.fieldType);
            case "unknown":
                return true;
            case "number":
                return ["number"].includes(sourceField.fieldType);
            case "date":
                return ["date"].includes(sourceField.fieldType);
            case "enumeration":
                return isOfType<IFieldEnumeration>(sourceField, "fieldType", "enumeration") && isOfType<IFieldEnumeration>(targetField, "fieldType", "enumeration") && isEqual(sourceField.items, targetField.items);
            case "reference":
                return (isOfType<IFieldReference>(sourceField, "fieldType", "reference") && isOfType<IFieldReference>(targetField, "fieldType", "reference")  && isEqual(sourceField.reference.type, targetField.reference.type))
                            || (isOfType<IFieldHid>(sourceField, "fieldType", "hid") && isOfType<IFieldReference>(targetField, "fieldType", "reference")  && isEqual(sourceField.idType, targetField.reference.type));
            case "multiple":
                return isOfType<IFieldMultiple>(sourceField, "fieldType", "multiple") && isOfType<IFieldMultiple>(targetField, "fieldType", "multiple")  && fieldCompare(sourceField.items, targetField.items);
        }

        return false;
    }

    return schemaCompare(sourceSchema, targetSchema);

}