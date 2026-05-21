import type { IDataInputScope, IFormState } from "herp-types";
import type { IFormOverrides } from "../../forms/FormInterfaces";

export interface ResolvedDataInput {
    allowDataInput: boolean;
    scope: IDataInputScope;
}

const EMPTY_SCOPE: IDataInputScope = {};

function mergeScope(base: IDataInputScope, patch: IDataInputScope): IDataInputScope {
    return {
        contextKeys: patch.contextKeys ?? base.contextKeys,
        excludeContextKeys: [
            ...(base.excludeContextKeys ?? []),
            ...(patch.excludeContextKeys ?? []),
        ].length > 0
            ? [...(base.excludeContextKeys ?? []), ...(patch.excludeContextKeys ?? [])]
            : undefined,
        pillTypes: patch.pillTypes ?? base.pillTypes,
        referenceType: patch.referenceType ?? base.referenceType,
    };
}

/**
 * Resolves the effective DataInput configuration for a single field. Precedence
 * (most specific wins): per-field override > form-level configuration.
 *
 * The field-resource-level `IFieldExpressions.allowed` is NOT merged here — it
 * stays on the field itself and is ANDed against `scope.pillTypes` at the
 * filter sites (PillSelector / PillUtilsSelect).
 */
export default function resolveDataInputScope(
    formConfiguration: IFormState["formConfiguration"],
    overrides: IFormOverrides | undefined,
    fieldPath: string,
): ResolvedDataInput {
    const formAllow = !!formConfiguration.allowDataInput;
    const formScope = formConfiguration.dataInputScope ?? EMPTY_SCOPE;

    const match = overrides?.dataInputByPath?.find(([re]) => re.test(fieldPath));
    if (!match) {
        return { allowDataInput: formAllow, scope: formScope };
    }

    const [, override] = match;
    const allowDataInput = override.allowDataInput ?? formAllow;
    if (!override.scope) {
        return { allowDataInput, scope: formScope };
    }
    const scope = override.scopeMerge === 'replace'
        ? override.scope
        : mergeScope(formScope, override.scope);
    return { allowDataInput, scope };
}
