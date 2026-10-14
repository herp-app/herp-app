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
 * (see `withReadOnlyFields`). A search form keeps the field usable.
 */
export function isFieldInputDisabled(field: Pick<IField, "options">, formConfiguration: IFormState["formConfiguration"] | undefined): boolean {
    return !!field.options?.disabled && formConfiguration?.mode !== FormValidationModes.search;
}
