import type { IField, IFieldWidget, ISchema, IValues } from 'herp-types';
import { isEqual } from 'lodash';
import { useCallback, useEffect, useMemo } from 'react';
import { useChanges, useDesignerSave } from '../save/DesignerSave';
import { isTempHid } from '../save/references';

/**
 * Side-effect-only sync that keeps `parent.fields[key]` (the embedded
 * IField map of a FieldDocument / FieldBlock / FieldMultiple-items host)
 * fresh against the latest sub-field + widget changes in the surrounding
 * DesignerSave scope.
 *
 * Why: each sub-field is a first-class field resource with its own
 * `field:create` / `field:update` ops, but rendering paths
 * (`FieldDocumentDefault` → `FieldsLayer` → `Field.tsx`) read directly off
 * `field.fields` — i.e. the embedded copy. Without re-syncing, renaming a
 * sub-field via FieldEdit or picking a widget for it would leave the
 * embedded copy stale, and the parent's preview would show old data (or
 * fall back to a default widget because the embedded `defaultInputWidget`
 * is still a hid string with no resolved object).
 *
 * The sync also re-keys schema entries when a sub-field's `name` rotates
 * (mirrors FormDesigner's entity-fields auto-sync), so the persisted form
 * stays consistent.
 *
 * Mounted by hosts that own a sub-field-bearing field — currently
 * `FieldStructureModal.ModalBody` and `DocumentLayoutPreview`. Single
 * implementation here so bug fixes (deeper inlining, throttling, etc.)
 * land in one place.
 */
export function EmbeddedSubFieldsSync({
    parentField, parentHid,
}: {
    parentField: IField & { fields?: ISchema };
    parentHid: string;
}) {
    const { pushChange } = useDesignerSave();
    const allChanges = useChanges();
    const fields = (parentField.fields ?? {}) as ISchema;

    // Latest sub-field snapshot per hid — picks both create and update ops.
    const subFieldDataByHid = useMemo<Record<string, IField>>(() => {
        const out: Record<string, IField> = {};
        for (const change of allChanges) {
            if (change.type !== 'field' || change.op.kind === 'delete') continue;
            const hid = change.op.kind === 'create' ? change.op.tempHid : change.op.hid;
            out[hid] = change.op.data as IField;
        }
        return out;
    }, [allChanges]);

    // Latest widget snapshot per hid. Same chain — once a sub-field's
    // `defaultInputWidget` is just a hid string, we inline the actual
    // widget object so the FieldDocument's preview iterates a fully-formed
    // schema and `Field.tsx` finds `effectiveWidget.widgetType`.
    const widgetDataByHid = useMemo<Record<string, IFieldWidget>>(() => {
        const out: Record<string, IFieldWidget> = {};
        for (const change of allChanges) {
            if (change.type !== 'inputWidget' && change.type !== 'displayWidget') continue;
            if (change.op.kind === 'delete') continue;
            const hid = change.op.kind === 'create' ? change.op.tempHid : change.op.hid;
            out[hid] = { ...(change.op.data as IFieldWidget), _hid: hid } as IFieldWidget;
        }
        return out;
    }, [allChanges]);

    const inlineWidgets = useCallback((field: IField): IField => {
        let out = field;
        for (const key of ['defaultInputWidget', 'defaultDisplayWidget'] as const) {
            const ref = (field as Record<string, unknown>)[key];
            const refHid = typeof ref === 'string'
                ? ref
                : (ref && typeof ref === 'object' && '_hid' in ref ? String((ref as { _hid: unknown })._hid) : undefined);
            if (!refHid) continue;
            const widgetData = widgetDataByHid[refHid];
            if (!widgetData) continue;
            out = { ...out, [key]: widgetData } as IField;
        }
        return out;
    }, [widgetDataByHid]);

    useEffect(() => {
        const next: ISchema = {};
        let changed = false;
        for (const [key, sub] of Object.entries(fields)) {
            const subHid = typeof sub === 'string'
                ? sub
                : (sub && typeof sub === 'object' && '_hid' in sub ? String((sub as IField)._hid) : '');
            // Drop entries whose tempHid create was cancelled — e.g. a
            // newly-added sub-field dragged onto the delete-zone. The
            // create-op is gone from the change-set, so `subFieldDataByHid`
            // has no entry; the embedded copy in parent.fields would
            // otherwise dangle as an orphan reference.
            if (subHid && isTempHid(subHid) && !subFieldDataByHid[subHid]) {
                changed = true;
                continue;
            }
            const latest = subHid ? subFieldDataByHid[subHid] : undefined;
            const baseField = latest
                ? ({ ...latest, _hid: subHid } as IField)
                : (typeof sub === 'object' ? sub as IField : undefined);
            const refreshed = baseField ? inlineWidgets(baseField) : sub;
            const liveName = latest && typeof latest.name === 'string' ? latest.name : undefined;
            const targetKey = liveName && liveName !== key && !fields[liveName] ? liveName : key;
            if (typeof sub === 'object' && isEqual(sub, refreshed) && targetKey === key) {
                next[key] = sub;
            } else {
                next[targetKey] = refreshed;
                if (targetKey !== key || !isEqual(sub, refreshed)) changed = true;
            }
        }
        if (changed && !isEqual(next, fields)) {
            pushChange({
                type: 'field',
                op: {
                    kind: 'update',
                    hid: parentHid,
                    data: { ...parentField, fields: next } as unknown as IValues,
                },
            });
        }
    }, [fields, subFieldDataByHid, inlineWidgets, parentField, parentHid, pushChange]);

    return null;
}
