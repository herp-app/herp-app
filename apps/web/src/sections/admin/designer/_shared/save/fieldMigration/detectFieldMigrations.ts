import { isEqual } from 'lodash';
import type { IField } from 'herp-types';
import type { DraftFieldMigration } from './types';

/**
 * @file Which data migrations a field change in a designer asks for (rename, type change,
 * remove, a default for records without a value). An emptied value counts as none.
 */

type FieldShape = { name?: unknown; fieldType?: unknown; defaultValue?: unknown; optional?: unknown };

/**
 * A field is required unless it says otherwise — the same rule the field classes validate by
 * (`this.optional !== true`), so an absent `optional` already means required.
 */
function isRequired(field: FieldShape): boolean {
    return field.optional !== true;
}

/**
 * Compare a field's previous (baseline) and current config and return the data-migration decisions
 * the change requires, with their strategy unset. A single edit can require several (e.g. a rename
 * plus a type change).
 *
 * A fresh field usually requires none — there are no stored values to migrate. A fresh *required*
 * one is the exception: every record that already exists lacks a value it is now supposed to have,
 * and filling them is the only way to give it one. So is a fresh field with a default: only a
 * create fills a default, so the existing records get it only through this migration. Whether any
 * record exists is not decided here — this stays pure, and the save gate drops the question for an
 * entity that holds none.
 *
 * Pure: no store/React imports. The caller injects the owning entity name + field hid.
 */
export function detectFieldMigrations(
    baseline: IField | undefined,
    current: IField | null,
    ctx: { entity: string; fieldHid: string },
): Array<DraftFieldMigration> {
    const base = { _fieldHid: ctx.fieldHid, entity: ctx.entity };

    if (!baseline) {
        const created = current as FieldShape | null;
        if (!created || (!isRequired(created) && created.defaultValue == null)) {
            return [];
        }
        return [{
            ...base,
            kind: 'setDefault',
            field: String(created.name ?? ''),
            value: created.defaultValue,
            fieldType: String(created.fieldType ?? ''),
            isNewField: true,
            ...(isRequired(created) ? {} : { optionalField: true }),
        }];
    }

    const prev = baseline as FieldShape;

    // Deleted field → a remove decision.
    if (current === null) {
        return [{ ...base, kind: 'remove', field: String(prev.name ?? '') }];
    }

    const next = current as FieldShape;
    const field = String(next.name ?? prev.name ?? '');
    const drafts: Array<DraftFieldMigration> = [];

    // Rename: a real name delta (block-variant keys are name-independent, and the store already
    // refrains from re-keying block parents, so those never reach here as a name change).
    if (prev.name && next.name && prev.name !== next.name) {
        drafts.push({ ...base, kind: 'rename', field, from: String(prev.name), to: String(next.name) });
    }

    // Type change.
    if (prev.fieldType !== next.fieldType) {
        drafts.push({ ...base, kind: 'changeType', field, fromType: String(prev.fieldType ?? ''), toType: String(next.fieldType ?? ''), fieldType: String(next.fieldType ?? '') });
    }

    // A default value change, or a field that has just become required. Both ask the operator the
    // same question — what do the records holding no value get — so one row covers both, and a
    // change that is each at once never produces two.
    //
    // Becoming required is the more consequential of the two: until now a record without a value was
    // valid, from now on it is not, and nothing else in the save path would mention that.
    // An emptied default arrives as null (the form's clear) and is no change from none.
    if (!isEqual(prev.defaultValue ?? undefined, next.defaultValue ?? undefined) || (isRequired(next) && !isRequired(prev))) {
        drafts.push({ ...base, kind: 'setDefault', field, value: next.defaultValue, fieldType: String(next.fieldType ?? ''), ...(isRequired(next) ? {} : { optionalField: true }) });
    }

    return drafts;
}
