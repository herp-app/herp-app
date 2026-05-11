import type { ISchema, IValues } from 'herp-types';

/**
 * Backend shape returned by `/fieldWidgets/types` — one entry per registered
 * widget type. Drives the widget chooser list, the live-preview mount, and
 * (for `multiple` widget types) the lock semantics on the items field
 * editor. Lives in `_shared` so widget consumers don't pull in the legacy
 * `forms/WidgetPreview` module.
 */
export interface WidgetTypeEntry {
    _hid: string;
    name: string;
    label: string;
    description?: string;
    widgetType: 'input' | 'display';
    /** Field-type filter — e.g. `Field__string`, `Field__document`. */
    forFieldsOf: string;
    /** When true, the widget renders an array of items rather than a single
     *  value. The items widget chooser locks to the parent's choice when this
     *  is set on the parent's chosen widget. */
    multiple?: boolean;
    configurationSchema?: ISchema;
    exampleConfiguration?: IValues;
}
