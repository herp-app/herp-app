import type { ISchema } from 'herp-types';

/**
 * Fields a user fills in when CREATING a config (view / form / display) — before
 * the designer opens. This is an ALLOW-list: everything not listed is excluded,
 * so designer-only settings (actions, headerTitle, defaultFilter / defaultSort /
 * defaultLimit, layouts, viewType, filterSchema, …) and auto-supplied keys
 * (`_hid`, `type`) never leak into the create form — and new designer fields stay
 * out automatically, without having to extend a disallow-list each time.
 */
export const CREATE_FORM_FIELDS = ['name', 'label', 'description', 'bundle', 'entity'] as const;

/**
 * Build the create-form schema by picking only the allowed fields from the full
 * config schema. Returns a NEW object — never mutates the (cached) source schema.
 *
 * @param omitEntityAndBundle drop `entity` + `bundle` when they're auto-supplied
 *   from the admin DataContext (the entity is already chosen).
 */
export function buildCreateSchema(
    schema: ISchema,
    opts?: { omitEntityAndBundle?: boolean },
): ISchema {
    const out: ISchema = {};
    for (const key of CREATE_FORM_FIELDS) {
        if (opts?.omitEntityAndBundle && (key === 'entity' || key === 'bundle')) continue;
        if (schema[key]) out[key] = schema[key];
    }
    return out;
}
