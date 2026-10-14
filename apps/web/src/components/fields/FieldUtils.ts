import type { FieldPath, IField, IFormState } from "herp-types";
import { FormValidationModes } from "herp-types";
import type { IFormOverrides } from "../forms/FormInterfaces";

type variants = Exclude<IFormOverrides["props"], undefined>;
type Keys = keyof variants;
export function getOverrides<K extends Keys>(type: K, overrides: IFormOverrides | undefined, path?: FieldPath): variants[K] {
    if (!overrides) {
        return undefined;
    }

    let props: variants[K] = undefined;

    // First overall props settings
    if (overrides?.props && overrides.props[type]) {
        props = overrides.props[type];
    }

    // find matching overrides per path
    if (path && overrides.propsByPath) {
        
        for (const rule of overrides.propsByPath.reverse()) {
            if (path.join(".").match(rule[0])) {
                props = rule[1] as variants[K];
            }
        }
    }
    
    return props;
}

/**
 * Whether an input widget renders its field read-only: the field is flagged `options.disabled`,
 * by its configuration or by the loaded record for a viewer who may read but not change it
 * (see `withReadOnlyFields`), or it is write-once (`protected`) and the form edits a saved record
 * — the server keeps a protected value once it is set, a create form still sets it. A search form
 * keeps the field usable.
 */
export function isFieldInputDisabled(field: Pick<IField, "options" | "protected">, formConfiguration: IFormState["formConfiguration"] | undefined): boolean {
    const mode = formConfiguration?.mode;
    if (mode === FormValidationModes.search) return false;
    return !!field.options?.disabled || (!!field.protected && mode === FormValidationModes.edit);
}
