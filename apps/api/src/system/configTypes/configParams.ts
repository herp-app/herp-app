import type { IMigrationOperationParams } from 'herp-types';
import type { IValues } from '../fields/BaseCollection.js';
import type { IConfigTypeDescriptor } from './defineConfigType.js';

/**
 * @file The `ensure<Type>` params of a designer save, built from a document by its descriptor's key
 * rules: identity, label and every key a designer sends, references as strings. Replaces a
 * service's hand-written params builder where the output is identical (Timeline; design C7: the
 * other services' builders differ per verb and need per-verb param specs first). Pure.
 */

export function configParams(descriptor: IConfigTypeDescriptor, values: IValues, bundleName: string): IMigrationOperationParams {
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
        // Undefined values stay in, as the hand-written builders leave them: the writer skips them.
        params[rule.key] = rule.reference ? (value === undefined || value === null ? undefined : String(value)) : value;
    }
    return params as IMigrationOperationParams;
}
