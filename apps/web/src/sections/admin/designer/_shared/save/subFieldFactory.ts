import type { IField, IFieldMultiple, IValues } from 'herp-types';
import getFieldDataEmpty, { type FieldTypes } from '../../../fields/fieldsEmptyData';
import { newTempHid, type DesignerChange, type TempHid } from './references';

/**
 * @file Creates a new sub-field with a unique key and a tempHid, plus the
 * extra creates it needs (e.g. the items of a multiple field).
 */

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
 *
 * `extraChanges`: when the new field embeds a sub-field that must itself
 * become a separate backend resource (e.g. `multiple.items`), the factory
 * also returns a `field:create` ChangeOp for that sub-resource. Callers
 * MUST push these alongside the main create — otherwise the embedded
 * `items` would be sent with its tempHid on the wire but no matching
 * field record on the backend, and any later `field:update` against that
 * hid (from ItemsChooserButton / nested FieldEdit) would 404.
 */
export function createNewSubField(
    fieldType: FieldTypes,
    bundle: string,
    taken: Set<string>,
): { tempHid: TempHid; key: string; data: IField; extraChanges: DesignerChange[] } | undefined {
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

    const extraChanges: DesignerChange[] = [];

    // FieldMultiple seeds with an embedded `items` IField — getFieldDataEmpty
    // ships it with a hardcoded `_hid: "multipleString"` that's neither a
    // real backend hid nor a designer tempHid. Promote it to a real tempHid
    // and emit a parallel `field:create`, so the items become a first-class
    // field record. parent.items stays the embedded IField with the real
    // tempHid, so render sites keep their shape. Live edits arrive through
    // `useResolvedField(items._hid, embeddedItems)`, which resolves against
    // the change-set that holds the `items` create.
    if (fieldType === 'multiple') {
        const seedItems = (data as IFieldMultiple).items;
        if (seedItems && typeof seedItems === 'object') {
            const itemsTempHid = newTempHid('field');
            const itemsData = { ...(seedItems as IField), _hid: itemsTempHid } as IField;
            (data as IFieldMultiple).items = itemsData;
            extraChanges.push({
                type: 'field',
                op: { kind: 'create', tempHid: itemsTempHid, data: itemsData as unknown as IValues },
            });
        }
    }

    return { tempHid, key, data, extraChanges };
}
