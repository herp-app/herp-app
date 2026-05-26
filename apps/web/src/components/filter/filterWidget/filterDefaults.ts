/** Default filter operator per field type. Used to pre-select an operator
 *  when the user picks a field, so they don't have to choose one manually
 *  for the common case. Field types not listed here have no preselection. */
export const DEFAULT_OPERATOR_BY_FIELDTYPE: Record<string, string> = {
    string: "$regex",
    serial: "$regex",
    number: "$eq",
    date: "$eq",
    boolean: "$eq",
    enumeration: "$in",
    reference: "$in",
    multiple: "$in",
    hid: "$eq",
};

export function getDefaultOperatorForFieldType(fieldType: string | undefined): string | undefined {
    if (!fieldType) return undefined;
    return DEFAULT_OPERATOR_BY_FIELDTYPE[fieldType];
}
