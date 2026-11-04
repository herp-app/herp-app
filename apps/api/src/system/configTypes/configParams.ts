import type { IMigrationOperationParams } from 'herp-types';
import type { IValues } from '../fields/BaseCollection.js';
import type { IConfigTypeDescriptor } from './defineConfigType.js';
import { EMPTINESS, clearedShapeOf, designerParamOf } from './keyRules.js';

/**
 * @file The `ensure<Type>` params of a designer save, built from a document by its descriptor's key
 * rules: identity, label and every key a designer sends, references (a single hid or a list of
 * them) as strings. Replaces a service's hand-written params builder where the output is identical
 * (Timeline, Menu, Dashboard, Persona, FieldWidget, Display, Form, Layout, Workflow; design C7: the
 * other services' builders differ per verb or in key order and keep theirs until proven identical).
 * On an update, a key the document held before and no longer holds was cleared in the designer: it
 * travels as `null` when its rule deletes a cleared key (B3c), so the yml loses it as the document
 * did; every other key keeps what the hand-written builders sent. `clearedValues` names those clears
 * in a designer's input, for a caller whose build drops them before the save. Pure.
 */

export function configParams(descriptor: IConfigTypeDescriptor, values: IValues, bundleName: string, previous?: IValues): IMigrationOperationParams {
    if (descriptor.persistence.kind !== 'migration') {
        throw new Error(`Config type "${descriptor.type}" is not written through migrations`);
    }
    const params: Record<string, unknown> = {
        _hid: String(values._hid),
        name: values.name,
        bundle: bundleName,
        bundleHid: String(values.bundle),
        label: values.label,
    };
    for (const rule of descriptor.persistence.keys) {
        if (rule.param === false) continue;
        const value = values[rule.key];
        // Every Emptiness holds null, so an update deletes the key for it.
        if (value === undefined && previous?.[rule.key] !== undefined && clearedShapeOf(rule)) {
            params[rule.key] = null;
            continue;
        }
        // Undefined values stay in, as the hand-written builders leave them: the writer skips them.
        params[rule.key] = designerParamOf(rule, value);
    }
    return params as IMigrationOperationParams;
}

/**
 * The keys a designer's `input` clears (null, or another value of the rule's cleared shape) among
 * those an update deletes when cleared, each as null; a key not sent is no clear. A save hands them
 * on past a build that drops a cleared value and would take the stored one back (B3c).
 */
export function clearedValues(descriptor: IConfigTypeDescriptor, input: IValues): IValues {
    if (descriptor.persistence.kind !== 'migration') {
        throw new Error(`Config type "${descriptor.type}" is not written through migrations`);
    }
    const cleared: IValues = {};
    for (const rule of descriptor.persistence.keys) {
        const shape = clearedShapeOf(rule);
        const value = input[rule.key];
        if (rule.param !== false && shape && value !== undefined && EMPTINESS[shape](value)) {
            cleared[rule.key] = null;
        }
    }
    return cleared;
}
