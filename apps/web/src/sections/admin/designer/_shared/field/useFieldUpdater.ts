import type { IField, IValues } from 'herp-types';
import { useCallback } from 'react';
import { useDesignerSave } from '../save/DesignerSave';

/**
 * Single source of truth for "push a field:update with a full snapshot".
 *
 * DesignerSave stores snapshots, not patches; every call site that mutates
 * a field has to spread the latest field, layer the patch on top, and
 * re-stamp `_hid` / `type` / `fieldType` / `bundle` so the wire shape
 * matches the API contract. Easy to forget a key, and ~6 call sites had
 * grown copies of the envelope (FieldEdit, ItemsChooserButton,
 * FieldStructureModal, BlockVariantsSection, the palette-drop path …).
 *
 * Usage:
 *
 *   const pushFieldUpdate = useFieldUpdater();
 *   pushFieldUpdate(field, { defaultDisplayWidget: newWidgetHid });
 *
 * The hook intentionally has no other shape (no parent re-keying, no
 * change-folding, no extra cleverness) — those live in `DesignerSave` /
 * `DesignerStore`, which the resulting `pushChange` flows through.
 */
export function useFieldUpdater(): (field: IField, patch: Partial<IField>) => void {
    const { pushChange } = useDesignerSave();
    return useCallback((field: IField, patch: Partial<IField>) => {
        pushChange({
            type: 'field',
            op: {
                kind: 'update',
                hid: String(field._hid),
                data: {
                    ...field,
                    ...patch,
                    _hid: field._hid,
                    type: 'field',
                    fieldType: field.fieldType,
                    bundle: field.bundle,
                } as IValues,
            },
        });
    }, [pushChange]);
}
