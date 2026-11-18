import type { ISchema, IValues, PresentationMode } from 'herp-types';
import { presentation } from 'herp-context';

/**
 * @file The `presentation` data-context key: how the enclosing host presents its record. Displays
 * publish `read` (seeded synchronously through their provider's initial data), forms `edit` or
 * `create`; layout visibility reads it as the `ctx_presentation` pseudo field. Holds the key's
 * static schema, the value builder and the constant read seed.
 */

/** The values a host publishes under the `presentation` key. */
export interface PresentationValues extends IValues {
    mode?: PresentationMode;
}

/** Static schema of the `presentation` key (contract `schemaSource: 'static'`). */
export const PRESENTATION_SCHEMA: ISchema = {
    mode: {
        _hid: '__presentation_mode',
        type: 'field',
        fieldType: 'enumeration',
        name: 'mode',
        label: 'Presentation',
        optional: true,
        items: { read: 'Read', edit: 'Edit', create: 'Create' },
    },
} as unknown as ISchema;

/** The values published for a presentation mode. */
export function presentationValues(mode: PresentationMode): PresentationValues {
    return { _hid: '', mode };
}

/** Initial data of a display's DataContextProvider: `read` from the very first render on. A
 *  constant, so the provider's seed reference never changes. */
export const READ_PRESENTATION_DATA: Record<string, { values: IValues; schema: ISchema }> = {
    [presentation.key]: { values: presentationValues('read'), schema: PRESENTATION_SCHEMA },
};
