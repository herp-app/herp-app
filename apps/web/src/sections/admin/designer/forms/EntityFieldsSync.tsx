import type { IEntity, IField, IForm, ISchema, IValues } from 'herp-types';
import { isEqual } from 'lodash';
import { useEffect, useMemo } from 'react';
import { useChange, useChanges, useDesignerSave } from '../_shared/save/DesignerSave';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import { placedFieldHid, type PlacedField } from '../_shared/layout/placedField';

/**
 * Side-effect-only sync that keeps `entity.fields` keyed by each pending
 * top-level field's *current* name. Mounts inside the form's
 * `<ElementPlacer>` so it can read which fields are actually placed on the
 * form's main canvas.
 *
 * Why placer-aware: a `field:create` op also fires for **sub-fields** of a
 * `FieldDocument` / `FieldBlock` (placed inside the document's own layout
 * editor). Those sub-fields must NOT be referenced from `entity.fields` —
 * only top-level placements do. The placer's `state.elements[].fieldHid`
 * is the canonical source of "what's on this form's canvas"; we filter
 * the change-set's create ops against it.
 *
 * On rename: the field doc's `field:update` carries the new `name`; we
 * re-key the entity record so the reference stays correct on save.
 */
export function EntityFieldsSync({
    form, entityHid,
}: {
    form: IForm;
    entityHid: string;
}) {
    const { pushChange } = useDesignerSave();
    const allChanges = useChanges();
    const entityChange = useChange('entity', entityHid);
    const placer = useElementPlacer<PlacedField>();

    // Set of field hids placed on the form's canvas. Sub-field placements
    // live in nested designers (e.g. document widget's own ElementPlacer)
    // and are NOT in this set — exactly what we want to exclude.
    const placedHids = useMemo<Set<string>>(() => {
        const out = new Set<string>();
        for (const el of placer.state.elements) {
            const h = placedFieldHid(el);
            if (h) out.add(h);
        }
        return out;
    }, [placer.state.elements]);

    // Latest name per top-level placed field. Three sources, in priority:
    //  1. `field:update` change op (live rename of an existing field).
    //  2. `field:create` change op (a newly-dropped field that hasn't been
    //     saved yet — its name lives only in the create op's data).
    //  3. The placement's own `fieldName` (set by the palette drop handler
    //     for cross-entity reuses where no field-change op exists, and by
    //     the saved-layout seeder so existing entries keep their key when
    //     unrelated field-change ops fire).
    // Without (3), advanced-mode drops of an existing field never made it
    // into `entity.fields` — the renderer then failed with "Field … not
    // found in entity" and the save couldn't key the placement.
    const namesByHid = useMemo<Record<string, string>>(() => {
        const out: Record<string, string> = {};
        // 3 first — placement-carried names. Lower-priority sources below
        // overwrite where they have fresher data. Only `field` variants
        // contribute (non-field placements don't belong in `entity.fields`).
        for (const el of placer.state.elements) {
            const h = placedFieldHid(el);
            if (!h || !el.fieldName) continue;
            out[h] = el.fieldName;
        }
        for (const change of allChanges) {
            if (change.type !== 'field') continue;
            const hid = change.op.kind === 'create'
                ? change.op.tempHid
                : change.op.kind === 'update' ? change.op.hid : undefined;
            if (!hid || !placedHids.has(hid)) continue;
            const data = (change.op.kind === 'delete' ? undefined : change.op.data) as { name?: unknown } | undefined;
            const name = data && typeof data.name === 'string' ? data.name : undefined;
            if (name) out[hid] = name;
        }
        return out;
    }, [allChanges, placedHids, placer.state.elements]);

    const expectedEntityFields = useMemo<ISchema>(() => {
        const base = (form.entity.fields ?? {}) as ISchema;
        const out: ISchema = { ...base };
        // Loaded entity carries embedded `IField` objects on each name key
        // (API depth-1 population). Plain `out[name] = hid` would override
        // an existing embedded entry with a hid-string for the SAME field —
        // turning the next `isEqual(currentFields, out)` check into a
        // permanent false negative and pushing an `entity:update` that has
        // no semantic change. Detect "already references this hid under
        // this name" and skip the override; only mutate for true creates
        // and true renames.
        const extractHid = (v: unknown): string | undefined => {
            if (typeof v === 'string') return v || undefined;
            if (v && typeof v === 'object' && '_hid' in v
                && typeof (v as { _hid: unknown })._hid === 'string') {
                return (v as { _hid: string })._hid;
            }
            return undefined;
        };
        for (const [hid, name] of Object.entries(namesByHid)) {
            const existingKey = Object.keys(base).find((k) => extractHid(base[k]) === hid);
            if (existingKey === name) continue; // already under the right name
            if (existingKey) delete out[existingKey]; // rename: drop old key
            out[name] = hid as unknown as IField;
        }
        return out;
    }, [form.entity.fields, namesByHid]);

    useEffect(() => {
        const currentFields = entityChange?.kind === 'update'
            ? ((entityChange.data as IEntity).fields ?? {}) as ISchema
            : ((form.entity.fields ?? {}) as ISchema);
        if (isEqual(currentFields, expectedEntityFields)) return;
        pushChange({
            type: 'entity',
            op: {
                kind: 'update',
                hid: entityHid,
                data: {
                    ...form.entity,
                    ...(entityChange?.kind === 'update' ? entityChange.data as Partial<IEntity> : {}),
                    fields: expectedEntityFields,
                } as unknown as IValues,
            },
        });
    }, [expectedEntityFields, entityChange, entityHid, form.entity, pushChange]);

    return null;
}
