import type { IField, IFieldTypeInformation, IFieldWidget, ISchema } from 'herp-types';
import type { IEntryRow } from './entryModel';
import { FormHelperText } from '@mui/material';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isEqual } from 'lodash';
import { useT } from '../../../translation/Translation';
import { getHid } from '../../../../utils/helper';
import { localFieldHid, localWidgetHid } from '../../../../utils/localFieldHid';
import { FieldResolverProvider, useFieldResolver } from '../../../../sections/admin/designer/_shared/field/FieldResolver';
import { hydrateField, useStoreSnapshot } from '../../../../sections/admin/designer/_shared/field/DesignerStore';
import { normalizeForResolver } from '../../../../sections/admin/designer/_shared/field/normalizeForResolver';
import FieldEdit from '../../../../sections/admin/designer/_shared/field/FieldEdit';
import { DesignerSave } from '../../../../sections/admin/designer/_shared/save/DesignerSave';
import { DesignerModeBoundary } from '../../../../sections/admin/designer/_shared/state/designerMode.atom';
import { entrySessionId, FORBIDDEN_NESTED_TYPES } from './entryModel';

interface Props {
    /** The selected row. Keyed by `entrySessionId` in the host, so only
     *  selecting another row remounts the pane — a rename does not. */
    row: IEntryRow;
    /** The manager's OWN schema map (the field's value). */
    schema: ISchema;
    /** Keys defined by the inherited parent schema. */
    inheritedKeys: Set<string>;
    /** The manager field's `allowedFieldTypes` gate, forwarded into every
     *  nested type picker (items chooser, group structure editor). */
    allowedFieldTypes?: Array<string>;
    /** Writes the next schema map; `followKey` moves the selection to the
     *  renamed row so it does not detach from the entry it edits. */
    onCommit: (next: ISchema, followKey?: string) => void;
}

/**
 * Designer-based settings editor for ONE schema entry: the REAL admin
 * `<FieldEdit>` mounted in its own local designer scope — the same seam the
 * workflow Ask-user-input form uses. Nothing is ever persisted via REST: the
 * `DesignerSave` runs `dryRun` and `save()` is never called; every edit lands
 * in the scope's DesignerStore, is hydrated back to the embedded entry shape
 * and committed upward as the manager field's VALUE. Compared to the former
 * generic settings form this adds the designer's structural editors (items
 * chooser for `multiple`, structure modal for repeatable groups) and the
 * widget choosers — widget instances are EMBEDDED in the entry (see the API's
 * `dynamicDocumentEmbeddedWidgets`).
 *
 * External-change detection mirrors the values widget: our own commits echo
 * back through the outer form and are recognised by comparing against what we
 * last wrote; anything else (a collaborator's edit, reset to inherited)
 * remounts the designer scope so the store re-seeds.
 */
function EntryDesignerPane({ row, schema, inheritedKeys, allowedFieldTypes, onCommit }: Props) {
    const t = useT();

    /** Entry this pane last committed (or last seeded). An incoming entry
     *  equal to this is our own echo; anything else is external. */
    const appliedRef = useRef<IField>();
    const seedRef = useRef<{ entry: IField; revision: number }>({ entry: row.entry, revision: 0 });
    if (!appliedRef.current || !isEqual(row.entry, appliedRef.current)) {
        // The designer store is keyed by hid — a legacy configuration-authored
        // entry without one gets a DERIVED hid (stable per key) stamped here,
        // which the next commit then persists.
        const entry = row.entry._hid
            ? row.entry
            : { ...row.entry, _hid: localFieldHid(String(row.entry.fieldType), row.key) };
        seedRef.current = { entry, revision: seedRef.current.revision + 1 };
        appliedRef.current = row.entry;
    }

    /** The name the user typed while it still collides with another key (see
     *  SettingsPane's collision rule — the entry stays under its current key
     *  until the typed name is unique). */
    const [collision, setCollision] = useState<string | undefined>(undefined);

    const handleEntryChange = useCallback((serialized: IField) => {
        const nextEntry: IField = { ...serialized };

        // Refining an inherited entry writes an OWN entry under the inherited
        // key — that shared key ties refinement and original together, so it
        // never rotates (the name setting is omitted for refinements).
        if (row.inherited) {
            nextEntry.name = row.key;
            appliedRef.current = nextEntry;
            setCollision(undefined);
            onCommit({ ...schema, [row.key]: nextEntry });
            return;
        }

        const typedName = typeof nextEntry.name === 'string' && nextEntry.name ? nextEntry.name : row.key;
        const collides = typedName !== row.key && (typedName in schema || inheritedKeys.has(typedName));
        const nextKey = collides ? row.key : typedName;
        nextEntry.name = nextKey;
        setCollision(collides ? typedName : undefined);
        appliedRef.current = nextEntry;

        if (nextKey === row.key) {
            onCommit({ ...schema, [row.key]: nextEntry });
            return;
        }

        // Rename: re-key in place so the entry keeps its position.
        const next: ISchema = {};
        for (const [key, entry] of Object.entries(schema)) {
            if (key === row.key) next[nextKey] = nextEntry;
            else next[key] = entry;
        }
        onCommit(next, nextKey);
    }, [row, schema, inheritedKeys, onCommit]);

    const fieldTypeFilter = useMemo(() => makeEntryTypeFilter(allowedFieldTypes), [allowedFieldTypes]);

    // A collision can dissolve from outside (the other entry gets removed or
    // renamed) — the hint only shows while it still holds.
    const activeCollision = collision && collision !== row.key
        && (collision in schema || inheritedKeys.has(collision))
        ? collision
        : undefined;

    return (
        <>
            <FieldResolverProvider key={`${entrySessionId(row)}#${seedRef.current.revision}`}>
                <DesignerSave dryRun>
                    <DesignerModeBoundary mode="input">
                        <EntryDesignerInner
                            entry={seedRef.current.entry}
                            omitSettings={row.inherited ? OMITTED_SETTINGS_REFINEMENT : OMITTED_SETTINGS}
                            fieldTypeFilter={fieldTypeFilter}
                            onEntryChange={handleEntryChange}
                        />
                    </DesignerModeBoundary>
                </DesignerSave>
            </FieldResolverProvider>
            {activeCollision && (
                <FormHelperText error>
                    {t('The name "$name" is already used by another field. The new name is applied once it is unique.', { $name: activeCollision })}
                </FormHelperText>
            )}
        </>
    );
}

// `bundle` is fixed by the manager field, and a refinement's key must never
// rotate — the name setting is what would rotate it.
const OMITTED_SETTINGS: readonly string[] = ['bundle'];
const OMITTED_SETTINGS_REFINEMENT: readonly string[] = ['bundle', 'name'];

/**
 * Gate for the designer's nested type pickers. `role: 'items'` may offer
 * `document` (that IS the repeatable group); everything else follows the
 * group-member rules — no containers, and `allowedFieldTypes` (when set)
 * narrows the rest exactly like the backend validation will.
 */
function makeEntryTypeFilter(allowedFieldTypes?: Array<string>) {
    const allowed = allowedFieldTypes && allowedFieldTypes.length > 0 ? new Set(allowedFieldTypes) : undefined;
    return (type: IFieldTypeInformation, role: 'items' | 'structure') => {
        const fieldType = type.fieldType;
        if (role === 'items' && fieldType === 'document') return true;
        if (FORBIDDEN_NESTED_TYPES.has(fieldType)) return false;
        if (allowed && !allowed.has(fieldType)) return false;
        return true;
    };
}

function EntryDesignerInner({ entry, omitSettings, fieldTypeFilter, onEntryChange }: {
    entry: IField;
    omitSettings: readonly string[];
    fieldTypeFilter: (type: IFieldTypeInformation, role: 'items' | 'structure') => boolean;
    onEntryChange: (serialized: IField) => void;
}) {
    const store = useFieldResolver();
    const hid = String(entry._hid);

    // Seed the scope's store once — the entry with its embedded sub-fields
    // and widgets becomes the baseline, exactly like FieldEditHost seeds a
    // loaded field config.
    const seededRef = useRef(false);
    useEffect(() => {
        if (!store || seededRef.current) return;
        const normalized = normalizeForResolver(entry);
        store.setBaseline([normalized.value as IField, ...normalized.fields], normalized.widgets);
        seededRef.current = true;
    }, [store, entry]);

    /**
     * TempHids the designer allocates (a widget picked in the chooser, a
     * group member added in the structure modal) rotated to stable local
     * hids. Sticky for the pane's lifetime so successive commits keep the
     * same identities — a flapping hid would churn the outer form value.
     */
    const hidRotationRef = useRef(new Map<string, string>());

    // Every store change after seeding: hydrate the flat store back to the
    // embedded entry shape and commit it upward — unless it is the seed echo
    // or equal to what we last pushed.
    const snapshot = useStoreSnapshot();
    const lastPushedRef = useRef<IField>(entry);
    useEffect(() => {
        if (!seededRef.current) return;
        const root = snapshot.fields[hid];
        if (!root) return;
        const hydrated = hydrateField(root, snapshot, entry);
        const serialized = serializeEntry(hydrated, hidRotationRef.current);
        if (isEqual(serialized, lastPushedRef.current)) return;
        lastPushedRef.current = serialized;
        onEntryChange(serialized);
    }, [snapshot, hid, entry, onEntryChange]);

    return (
        <FieldEdit
            hid={hid}
            field={entry}
            omitSettings={omitSettings}
            fieldTypeFilter={fieldTypeFilter}
        />
    );
}

/**
 * The hydrated designer field turned into what the record VALUE stores:
 * every in-flight designer tempHid (`__tmp_*`) rotated to a stable local
 * hid, widget `widgetType` collapsed to its hid string, and cleared widget
 * slots (`undefined` from a designer delete) dropped. Pure and non-mutating.
 */
function serializeEntry(field: IField, rotation: Map<string, string>): IField {
    const rotate = (tempHid: string, make: () => string): string => {
        const existing = rotation.get(tempHid);
        if (existing) return existing;
        const stable = make();
        rotation.set(tempHid, stable);
        return stable;
    };

    const serializeWidget = (widget: IFieldWidget, ownerHid: string): IFieldWidget => {
        const out: Record<string, unknown> = { ...widget };
        const widgetHid = String(out._hid ?? '');
        if (!widgetHid || widgetHid.startsWith('__tmp_')) {
            out._hid = widgetHid ? rotate(widgetHid, localWidgetHid) : localWidgetHid();
        }
        // The registry reference must be a hid string on the wire.
        if (out.widgetType && typeof out.widgetType === 'object') {
            out.widgetType = getHid(out.widgetType as Parameters<typeof getHid>[0]);
        }
        // A chooser stamps `forField` with the owning field's hid — which may
        // be a tempHid; the owner's rotated hid is the correct reference.
        if (typeof out.forField === 'string' && out.forField.startsWith('__tmp_')) {
            out.forField = ownerHid;
        }
        return out as unknown as IFieldWidget;
    };

    const walk = (node: IField): IField => {
        const out: Record<string, unknown> = { ...node };

        const ownHid = String(out._hid ?? '');
        if (ownHid.startsWith('__tmp_')) {
            out._hid = rotate(ownHid, () => localFieldHid(String(out.fieldType ?? 'unknown')));
        }
        const stableHid = String(out._hid ?? '');

        for (const key of ['defaultInputWidget', 'defaultDisplayWidget'] as const) {
            const value = out[key];
            if (value === undefined) {
                delete out[key]; // a designer delete leaves `undefined` behind
            } else if (value && typeof value === 'object') {
                out[key] = serializeWidget(value as IFieldWidget, stableHid);
            }
        }

        const items = out.items;
        if (items && typeof items === 'object') {
            out.items = walk(items as IField);
        }
        const fields = out.fields;
        if (fields && typeof fields === 'object') {
            const nextFields: Record<string, unknown> = {};
            for (const [key, member] of Object.entries(fields as Record<string, unknown>)) {
                nextFields[key] = member && typeof member === 'object' ? walk(member as IField) : member;
            }
            out.fields = nextFields;
        }

        return out as unknown as IField;
    };

    return walk(field);
}

export default EntryDesignerPane;
