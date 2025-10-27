import type { FieldPath } from "herp-types";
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