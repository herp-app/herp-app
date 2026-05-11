import type { IField } from 'herp-types';
import getFieldDataEmpty, { type FieldTypes } from '../../../fields/fieldsEmptyData';
import { newTempHid, type TempHid } from './references';

/**
 * Allocate a fresh sub-field IField with a unique key + tempHid. Used
 * wherever a "new field of type X" is dropped onto a canvas
 * (FormDesignerInner, DocumentLayoutPreview, FieldStructureEditor's
 * `appendField`). Returns `undefined` when `getFieldDataEmpty` doesn't
 * recognise the field type.
 *
 * - `taken` keeps name collisions with already-present keys at bay; the
 *   factory appends a numeric suffix until the name is unique.
 * - `_hid` is a freshly-generated tempHid in the `__tmp_field_*` namespace
 *   so DesignerSave's reference rewriter can swap it on save.
 */
export function createNewSubField(
    fieldType: FieldTypes,
    bundle: string,
    taken: Set<string>,
): { tempHid: TempHid; key: string; data: IField } | undefined {
    const empty = getFieldDataEmpty(fieldType, bundle);
    if (!empty) return undefined;
    let key = empty.name;
    let suffix = 1;
    while (taken.has(key)) {
        suffix++;
        key = `${empty.name}${suffix}`;
    }
    const tempHid = newTempHid('field');
    const data = {
        ...empty,
        _hid: tempHid,
        name: key,
        label: suffix > 1 ? `${empty.label} ${suffix}` : empty.label,
    } as IField;
    return { tempHid, key, data };
}
