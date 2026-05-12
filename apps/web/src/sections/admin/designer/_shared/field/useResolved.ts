import type { IField, IFieldWidget, IValues } from 'herp-types';
import { useMemo } from 'react';
import { useChange, useSavedSnapshot } from '../save/DesignerSave';
import { useFieldFromResolver, useWidgetFromResolver } from './FieldResolver';

/**
 * Single source of truth for "look up the latest version of a designer
 * resource the user is editing". Replaces the ad-hoc resolution logic that
 * grew copy-pasted across FieldChip, FieldStructureEditor, FieldEdit,
 * DocumentLayoutPreview and WidgetSelector — every consumer was doing the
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
    return useMemo<IField | undefined>(() => {
        if (change?.kind === 'create') {
            return { ...(change.data as IField), _hid: change.tempHid };
        }
        if (change?.kind === 'update') {
            const base = loaded ?? fromResolver;
            if (base) return { ...base, ...(change.data as Partial<IField>), _hid: hid } as IField;
            return { ...(change.data as IField), _hid: hid };
        }
        if (loaded) return { ...loaded, _hid: hid } as IField;
        if (saved) return { ...saved, _hid: hid } as IField;
        if (fromResolver) return { ...fromResolver, _hid: hid } as IField;
        return undefined;
    }, [change, saved, loaded, fromResolver, hid]);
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
