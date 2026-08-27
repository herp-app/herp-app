import type { IField, ISchema } from 'herp-types';
import { cloneDeep, get as getPath, set as setPath } from 'lodash';

interface IBindSetting { from: string; into: string }

function applyBindings(definition: IField, entry: IField): IField | undefined {
    const clone = cloneDeep(definition) as IField & { bindSetting?: IBindSetting; fields?: Record<string, IField>; items?: IField };

    const bind = clone.bindSetting;
    if (bind) {
        delete clone.bindSetting;
        const source = getPath(entry, bind.from) as unknown;
        // No source value, nothing the editor could offer — the setting hides
        // until its dependency is set (e.g. allowed terms without a vocabulary).
        if (source === undefined || source === null || source === '') return undefined;
        setPath(clone as object, bind.into, source);
    }

    if (clone.fields) {
        const nextFields: Record<string, IField> = {};
        for (const [key, sub] of Object.entries(clone.fields)) {
            const bound = applyBindings(sub, entry);
            if (bound) nextFields[key] = bound;
        }
        clone.fields = nextFields;
    }
    if (clone.items) {
        const boundItems = applyBindings(clone.items, entry);
        if (!boundItems) return undefined;
        clone.items = boundItems;
    }

    return clone;
}

/**
 * Resolves settings whose DEFINITION depends on another setting's current
 * value: a definition carrying `bindSetting: { from, into }` (declared in the
 * field type's settings meta, e.g. the allowed-terms picker bound to the
 * entry's own vocabulary) gets the field's `from` value copied to its `into`
 * path before rendering. Without a source value the setting is dropped.
 * Generic — the consumer knows the mechanism, never the field type.
 */
export function bindDependentSettings(settingsSchema: ISchema, entry: IField): ISchema {
    const output: ISchema = {};
    for (const [key, definition] of Object.entries(settingsSchema)) {
        const bound = applyBindings(definition as IField, entry);
        if (bound) output[key] = bound as ISchema[string];
    }
    return output;
}
