import { isEqual } from 'lodash';
import type { IField } from 'herp-types';
import type { DraftFieldMigration } from './types';

type FieldShape = { name?: unknown; fieldType?: unknown; defaultValue?: unknown };

/**
 * Compare a field's previous (baseline) and current config and return the data-migration decisions
 * the change requires, with their strategy unset. A single edit can require several (e.g. a rename
 * plus a type change). A fresh field (no baseline) requires none — creates never prompt.
 *
 * Pure: no store/React imports. The caller injects the owning entity name + field hid.
 */
export function detectFieldMigrations(
    baseline: IField | undefined,
    current: IField | null,
    ctx: { entity: string; fieldHid: string },
): Array<DraftFieldMigration> {
    if (!baseline) {
        return [];
    }

    const base = { _fieldHid: ctx.fieldHid, entity: ctx.entity };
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

    // Default value change.
    if (!isEqual(prev.defaultValue, next.defaultValue)) {
        drafts.push({ ...base, kind: 'setDefault', field, value: next.defaultValue, fieldType: String(next.fieldType ?? '') });
    }

    return drafts;
}
