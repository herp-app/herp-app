import type { FieldPath, IField, IFieldBlock, IFieldDocument, IFieldEnumeration, IFieldHid, IFieldMultiple, IFieldReference, ISchema } from "herp-types";
import { isEqual } from "lodash";
import { isOfType } from "./helper";


/**
 * Reference-type compatibility with prefix-wildcard semantics. Reference
 * type names follow the convention `<Base>__<bundle>__<entity>` (e.g.
 * `Content__his_website__product`). The bare `<Base>` form (e.g.
 * `Content`) is treated as a wildcard that matches any specialised type
 * sharing the base prefix.
 *
 * Examples:
 *   - `Content` ↔ `Content`                                → true (exact)
 *   - `Content` ↔ `Content__his_website__product`          → true (wildcard)
 *   - `Content__his_website__product` ↔ `Content`          → true (wildcard, reverse)
 *   - `Content__his_website__product` ↔ `Content__other__x` → false (different specialisations)
 *   - `Display` ↔ `Content`                                → false
 *
 * The bundle segment is treated as a locator, not part of the type identity:
 * two fully-qualified `<base>__<bundle>__<entity>` types match when their base
 * and entity agree, even if the bundle token differs in format. This tolerates
 * the bundle being expressed as a HID in some contexts (e.g. the designer's
 * synthetic `contentId` schema) and as a name in others (stored reference
 * fields) — both denote the same content type.
 *   - `Content__Bundle.abc__customer` ↔ `Content__crm__customer` → true
 */
function referenceTypeMatches(a: string, b: string): boolean {
    if (a === b) return true;
    if (b.startsWith(`${a}__`)) return true;
    if (a.startsWith(`${b}__`)) return true;
    const pa = a.split("__");
    const pb = b.split("__");
    if (pa.length === 3 && pb.length === 3 && pa[0] === pb[0] && pa[2] === pb[2]) return true;
    return false;
}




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
                // A `string` target accepts any pill whose value renders to a
                // string at runtime. `reference` + `hid` pills carry a hid
                // string and so are valid — useful when embedding a hid
                // inside a free-text template body (`"Customer #
                // {{context(formValues:./customerId;)}}"`). Strict matching
                // would block these despite the runtime value being a string.
                // `unknown` sources (workflow vars, dynamic node outputs like
                // trigger.content) are stringified at runtime too — blocking
                // them would neuter string interpolation for those pills;
                // mis-typed values still fail loudly in the runtime guards.
                return ["string", "boolean", "date", "enumeration", "number", "password", "serial", "reference", "hid", "unknown"].includes(sourceField.fieldType);
            case "unknown":
                return true;
            case "number":
                return ["number"].includes(sourceField.fieldType);
            case "date":
                return ["date"].includes(sourceField.fieldType);
            case "enumeration":
                return isOfType<IFieldEnumeration>(sourceField, "fieldType", "enumeration") && isOfType<IFieldEnumeration>(targetField, "fieldType", "enumeration") && isEqual(sourceField.items, targetField.items);
            case "reference":
                // Workflow/context sources carry hids as PLAIN STRINGS
                // (trigger.actor, currentUser paths, vars, untyped node
                // outputs) — blocking string/unknown would disable every
                // dynamic hid binding for reference inputs; mis-typed values
                // still fail loudly in the runtime guards.
                if (["string", "unknown"].includes(sourceField.fieldType)) return true;
                return (isOfType<IFieldReference>(sourceField, "fieldType", "reference") && isOfType<IFieldReference>(targetField, "fieldType", "reference") && referenceTypeMatches(sourceField.reference.type, targetField.reference.type))
                            || (isOfType<IFieldHid>(sourceField, "fieldType", "hid") && isOfType<IFieldReference>(targetField, "fieldType", "reference") && referenceTypeMatches(sourceField.idType, targetField.reference.type));
            case "multiple":
                // `unknown` sources (workflow vars, untyped node outputs) may
                // carry arrays at runtime — blocking them would make list
                // inputs (e.g. ForEach items) unusable with dynamic values;
                // a mis-typed value still fails loudly in the runtime guards.
                if (sourceField.fieldType === "unknown") return true;
                return isOfType<IFieldMultiple>(sourceField, "fieldType", "multiple") && isOfType<IFieldMultiple>(targetField, "fieldType", "multiple")  && fieldCompare(sourceField.items, targetField.items);
            case "referenceMultiple": {
                // Same dynamic-source tolerance as `reference`: plain-string
                // hids (trigger.actor, currentUser paths, vars) and unknown
                // shapes pass; typed reference/hid sources must match ANY of
                // the declared target types.
                if (["string", "unknown"].includes(sourceField.fieldType)) return true;
                const targets = (targetField as IField & { references?: Array<{ type: string }> }).references ?? [];
                if (isOfType<IFieldReference>(sourceField, "fieldType", "reference")) {
                    return targets.some((target) => referenceTypeMatches(sourceField.reference.type, target.type));
                }
                if (isOfType<IFieldHid>(sourceField, "fieldType", "hid")) {
                    return targets.some((target) => referenceTypeMatches(sourceField.idType, target.type));
                }
                return false;
            }
        }

        return false;
    }

    return schemaCompare(sourceSchema, targetSchema);

}