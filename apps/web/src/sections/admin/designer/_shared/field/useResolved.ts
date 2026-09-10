import type { IField, IFieldWidget, ILayout, IValues } from 'herp-types';
import { useMemo } from 'react';
import { useChange, useSavedSnapshot } from '../save/DesignerSave';
import { useFieldFromResolver, useWidgetFromResolver } from './FieldResolver';
import { hydrateField, useDesignerStore, useStoreSnapshot } from './DesignerStore';

/**
 * Single source of truth for "look up the latest version of a designer
 * resource the user is editing". Replaces the ad-hoc resolution logic that
 * grew copy-pasted across FieldChip, FieldStructureEditor, FieldEdit,
 * DocumentLayoutPreview and WidgetConfigurator — every consumer was doing the
 * same change-set → saved-snapshot → loaded fallback chain with subtle
 * inconsistencies.
 *
 * Resolution order, in priority:
 *   1. Pending `change.op` for this hid in the current scope
 *      (`kind: 'create'` or `'update'` → fresh data)
 *   2. `savedSnapshot` (last successfully-saved data — survives clearChanges)
 *   3. `loaded` fallback the caller supplies (loaded fetch, embedded value)
 *   4. `<FieldResolverProvider>` map — populated by the DataLoader boundary
 *      (P4): every embedded sub-field/widget from the initial load lives
 *      here, so render sites that only have a hid-string can still
 *      resolve the full IField without a fetch.
 *
 * The hook always normalizes `_hid` on the returned object: for a create
 * we set it to the create's tempHid, for everything else to the queried
 * hid. Callers no longer need to spread `{ _hid: ... }` themselves.
 */

/** Resolve a field by hid. `loaded` is the fall-through (e.g. an embedded
 *  IField from a parent's `fields` map, or a fetched record). */
export function useResolvedField(
    hid: string,
    loaded?: IField | undefined,
): IField | undefined {
    const change = useChange('field', hid);
    const saved = useSavedSnapshot<IField>('field', hid);
    const fromResolver = useFieldFromResolver(hid);
    const snapshot = useStoreSnapshot();
    const store = useDesignerStore();
    return useMemo<IField | undefined>(() => {
        // Runtime (no designer store, no pending change, no saved snapshot):
        // the embedded field IS the result. Skipping the hydration walk here
        // matters — a 500-row table calls this once per cell.
        if (store === null && change === undefined && saved === undefined) {
            return loaded;
        }
        // The store (`fromResolver`) is the single source of truth: every
        // `pushChange` for fields/widgets forwards into it synchronously, and
        // `applySetField` rotates parent `.fields[oldName] → .fields[newName]`
        // when a sub-field is renamed. The change-set's per-op `data` is NOT
        // rotated, so spreading `change.data` over the store would re-introduce
        // stale keys. Hence: when the store has the field, use it verbatim;
        // only fall back to `change`/`loaded`/`saved` when the store doesn't
        // yet carry an entry for this hid.
        let result: IField | undefined;
        if (fromResolver) {
            result = { ...fromResolver, _hid: hid } as IField;
        } else if (change?.kind === 'create') {
            result = { ...(change.data as IField), _hid: change.tempHid };
        } else if (change?.kind === 'update') {
            result = loaded
                ? ({ ...loaded, ...(change.data as Partial<IField>), _hid: hid } as IField)
                : ({ ...(change.data as IField), _hid: hid });
        } else if (loaded) {
            result = { ...loaded, _hid: hid } as IField;
        } else if (saved) {
            result = { ...saved, _hid: hid } as IField;
        }
        if (!result) return undefined;
        // Preserve explicit widget overlays from `loaded` when the caller
        // injected a per-placement override the store version doesn't carry —
        // without this, FieldChip's per-placement override (built as
        // `{ ...field, defaultInputWidget: overrideWidget }`) OR FieldBlockContent's
        // per-variant override (built as `{ ...sub, defaultDisplayWidget: overrideHid }`)
        // would be silently swapped out for the store's field (which only has the
        // field-level default, if any). The store wins for field identity /
        // sub-field structure / renames; `loaded` wins for an injected override
        // that wasn't pushed through `setField`.
        //
        // The override may be either an embedded widget OBJECT (FieldChip) or a
        // bare hid STRING (FieldBlockContent's variants), so compare by resolved
        // hid — a string override was previously dropped, which lost the block
        // variant widgets in the designer preview while runtime kept them.
        if (loaded) {
            const lInputHid = extractWidgetHid((loaded as IField).defaultInputWidget);
            const lDisplayHid = extractWidgetHid((loaded as IField).defaultDisplayWidget);
            if (lInputHid && extractWidgetHid((result as IField).defaultInputWidget) !== lInputHid) {
                result = { ...result, defaultInputWidget: (loaded as IField).defaultInputWidget };
            }
            if (lDisplayHid && extractWidgetHid((result as IField).defaultDisplayWidget) !== lDisplayHid) {
                result = { ...result, defaultDisplayWidget: (loaded as IField).defaultDisplayWidget };
            }
        }
        // P4: re-embed sub-field/widget hid references from the flat store
        // so runtime renderers (FieldsLayer / FieldBlockDefault /
        // FieldMultipleDefault / …) see the embedded shape they expect.
        // `loaded` is passed as a fallback so missing sub-fields can be
        // satisfied from the original embedded shape during the initial
        // render (before `setBaseline` has populated the store).
        return hydrateField(result, snapshot, loaded);
    }, [change, saved, loaded, fromResolver, hid, snapshot, store]);
}

/** Resolve an input or display widget by hid. Mirrors `useResolvedField`. */
export function useResolvedWidget(
    hid: string,
    mode: 'input' | 'display',
    loaded?: IFieldWidget | undefined,
): IFieldWidget | undefined {
    const type = mode === 'input' ? 'inputWidget' : 'displayWidget';
    const change = useChange(type, hid);
    const saved = useSavedSnapshot<IFieldWidget>(type, hid);
    const fromResolver = useWidgetFromResolver(hid);
    return useMemo<IFieldWidget | undefined>(() => {
        if (change?.kind === 'create') {
            return { ...(change.data as IValues), _hid: change.tempHid } as unknown as IFieldWidget;
        }
        if (change?.kind === 'update') {
            return { ...(change.data as IValues), _hid: hid } as IFieldWidget;
        }
        if (loaded && typeof loaded === 'object' && 'widgetType' in loaded
            && (loaded as IFieldWidget).widgetType) {
            return loaded;
        }
        if (saved) return { ...saved, _hid: hid } as IFieldWidget;
        if (fromResolver) return { ...fromResolver, _hid: hid } as IFieldWidget;
        return undefined;
    }, [change, saved, loaded, fromResolver, hid]);
}

/**
 * Resolve a layout document by hid against the designer change-set / saved
 * snapshot. Returns undefined when no scoped data is available — runtime
 * widgets (e.g. `FieldDocumentDefault`) call this BEFORE falling back to a
 * `/layouts/<hid>` fetch, so a freshly-forked custom layout (whose tempHid
 * cannot be fetched from the backend) still renders previews correctly.
 *
 * Outside a `<DesignerSave>` scope all reads return undefined; the caller's
 * `useConfiguration` fetch takes over for real-hid lookups.
 */
export function useResolvedLayout(hid: string | undefined): ILayout | undefined {
    const change = useChange('layout', hid ?? '');
    const saved = useSavedSnapshot<ILayout>('layout', hid ?? '');
    return useMemo<ILayout | undefined>(() => {
        if (!hid) return undefined;
        if (change?.kind === 'create') {
            return { ...(change.data as ILayout), _hid: change.tempHid } as ILayout;
        }
        if (change?.kind === 'update') {
            return { ...(change.data as ILayout), _hid: hid } as ILayout;
        }
        if (saved) return { ...saved, _hid: hid } as ILayout;
        return undefined;
    }, [change, saved, hid]);
}

/** Pull a field's widget hid out of an embedded ref or a hid string. Common
 *  preamble before `useResolvedWidget` since field.defaultInputWidget can
 *  carry either shape. */
export function extractWidgetHid(value: unknown): string | undefined {
    if (!value) return undefined;
    if (typeof value === 'string') return value || undefined;
    if (typeof value === 'object' && '_hid' in value && (value as { _hid: unknown })._hid) {
        return String((value as { _hid: unknown })._hid);
    }
    return undefined;
}
