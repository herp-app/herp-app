import type { FormFieldStates, ISchema, IValues } from "herp-types";
import * as _ from "lodash";
import { getFieldSettingsBySchemaPath } from "./formContext/getFieldSettings";

/**
 * @file Which fields of a form the user emptied, and the save payload with them as `null`. The
 * api reads `null` as "empty this field" and an absent key as "keep it", so a field that is left
 * out of the payload would keep its stored value.
 */

/** Field types whose stored value never reaches the form: an empty input there means "unchanged". */
const WRITE_ONLY_TYPES = new Set(["password", "serial"]);

const isEmpty = (value: unknown): boolean => value === null || value === undefined;

/**
 * The paths of the fields the user emptied: someone edited them (a silent write by a widget does
 * not count), they held a value when the form loaded, and they hold none now.
 */
export function clearedFieldPaths(fields: FormFieldStates, schema: ISchema): Array<string> {
    const cleared: Array<string> = [];
    for (const [fieldPath, field] of Object.entries(fields)) {
        if (field.excluded || !isEmpty(field.value) || isEmpty(field.initialValue) || field.initialValue === "") {
            continue;
        }
        if ((field.edits?.length ?? 0) === 0) {
            continue;
        }
        const settings = getFieldSettingsBySchemaPath(schema, field.schemaPath);
        if (settings && WRITE_ONLY_TYPES.has(settings.fieldType)) {
            continue;
        }
        cleared.push(fieldPath);
    }
    return cleared;
}

/** The values with every emptied field set to `null` (see clearedFieldPaths). */
export function withClearedFields(values: IValues, fields: FormFieldStates, schema: ISchema): IValues {
    const paths = clearedFieldPaths(fields, schema);
    if (paths.length === 0) {
        return values;
    }
    const output = _.cloneDeep(values);
    for (const fieldPath of paths) {
        _.set(output, _.toPath(fieldPath), null);
    }
    return output;
}
