import type { IField, IFieldWidget } from 'herp-types';
import type { IPlacedElement } from '../element-placer';

/** A single element placed on a Display canvas. In step 1 these are always references to entity
 *  fields (no creation, no generic widgets). The element's `id` is the field's SCHEMA KEY (matching
 *  the value path in entity content — runtime DisplayFieldsLayer uses the same key for value lookup
 *  via `Object.entries(schema)`). `fieldHid` is the entity field's `_hid` for slot serialization.
 *  The full field config is carried so the canvas preview can render `defaultDisplayWidget` without
 *  an extra lookup.
 *
 *  Step 2: an optional `widget` per placement overrides the entity field's
 *  `defaultDisplayWidget`. Persisted in `slot.widget` on the layout configuration. */
export interface IDisplayDesignerElement extends IPlacedElement {
    id: string;
    fieldHid: string;
    field: IField;
    widget?: IFieldWidget;
}
