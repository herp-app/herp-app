import type { IDisplay, IEntity, IField, IFieldWidget, ILayout } from 'herp-types';
import { useState, useCallback } from 'react';
import Axios from 'axios';
import Config from '../../../../Config';
import { useT } from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';
import type { FieldDefaultWidgetEdits } from './DisplayDesignerComponent';

export type SaveStatus = 'idle' | 'saving' | 'success' | 'error';

interface SaveState {
    status: SaveStatus;
    message: string;
    errors: string[];
}

const isExistingWidgetHid = (hid: unknown): boolean =>
    !!hid && typeof hid === 'string' && /^FieldWidget\.[0-9a-f]{24}$/.test(hid);

/** Persists an `IDisplay` via the REST API.
 *  Order of operations (mirrors `useFormDesignerSave`):
 *  1. Save changed field-default-widgets to /fieldWidgets (POST new, PUT existing).
 *  2. Patch the affected entity fields (PUT /fields/:hid) with the new defaultDisplayWidget HID.
 *  3. Resolve the layout reference: template mode → string HID; custom mode → POST/PUT /layouts.
 *  4. POST /displays (new) or PUT /displays/:hid (update). */
export default function useDisplayDesignerSave(onComplete?: (next: IDisplay) => void) {
    const t = useT();
    const [saveState, setSaveState] = useState<SaveState>({ status: 'idle', message: '', errors: [] });

    const save = useCallback(async (
        next: IDisplay,
        fieldDefaultWidgetEdits: FieldDefaultWidgetEdits = {},
        entity?: IEntity,
    ) => {
        setSaveState({ status: 'saving', message: t('Saving...'), errors: [] });
        try {
            // ── Step 1: save changed field default widgets ─────────────────
            const widgetHidByFieldHid: Record<string, string | null> = {};
            for (const [fieldHid, widget] of Object.entries(fieldDefaultWidgetEdits)) {
                if (widget === null) {
                    widgetHidByFieldHid[fieldHid] = null;
                    continue;
                }
                const existingHid = widget._hid && isExistingWidgetHid(widget._hid.toString())
                    ? widget._hid.toString()
                    : undefined;
                setSaveState(s => ({ ...s, message: t('Saving widget %widget%', { '%widget%': widget.label ?? widget.name ?? '' }) }));
                if (existingHid) {
                    await Axios.put<IFieldWidget>(`${Config.backend_uri}/fieldWidgets/${existingHid}`, widget);
                    widgetHidByFieldHid[fieldHid] = existingHid;
                } else {
                    const { _hid: _omit, ...widgetToCreate } = widget as IFieldWidget & { _hid?: unknown };
                    const created = await Axios.post<IFieldWidget>(`${Config.backend_uri}/fieldWidgets`, widgetToCreate);
                    widgetHidByFieldHid[fieldHid] = created.data?._hid?.toString() ?? null;
                }
            }

            // ── Step 2: PATCH each affected entity field with the new defaultDisplayWidget reference ─
            if (Object.keys(widgetHidByFieldHid).length > 0 && entity) {
                const fieldsByHid = new Map<string, IField>();
                const fieldsObj = entity.fields as Record<string, IField> | undefined;
                if (fieldsObj && typeof fieldsObj === 'object') {
                    for (const key of Object.keys(fieldsObj)) {
                        const f = fieldsObj[key];
                        if (f && typeof f === 'object' && '_hid' in f) {
                            fieldsByHid.set(f._hid.toString(), f);
                        }
                    }
                }

                for (const [fieldHid, newWidgetHid] of Object.entries(widgetHidByFieldHid)) {
                    const field = fieldsByHid.get(fieldHid);
                    if (!field) continue;
                    setSaveState(s => ({ ...s, message: t('Updating field %field%', { '%field%': field.label ?? field.name }) }));
                    const fieldPayload: Partial<IField> = {
                        ...field,
                    };
                    // Deflate the IField's widget refs to HID strings — the API expects strings, not
                    // populated objects, on writes.
                    (fieldPayload as any).defaultDisplayWidget = newWidgetHid ?? undefined;
                    if (fieldPayload.defaultInputWidget && typeof fieldPayload.defaultInputWidget === 'object') {
                        const inputHid = getHid((fieldPayload.defaultInputWidget as IFieldWidget)._hid);
                        if (inputHid) (fieldPayload as any).defaultInputWidget = inputHid;
                    }
                    await Axios.put<IField>(`${Config.backend_uri}/fields/${fieldHid}`, fieldPayload);
                }
            }

            // ── Step 3: resolve layout reference ───────────────────────────
            const layouts = Array.isArray(next.layouts) ? [...next.layouts] : [];
            const main = layouts[0];
            if (main && typeof main.layout === 'object' && main.layout) {
                const layoutObj = main.layout as Partial<ILayout> & { _hid?: { toString(): string } | string; root: ILayout['root'] };
                const layoutHid = layoutObj._hid ? layoutObj._hid.toString() : undefined;
                const layoutPayload = {
                    type: 'layout' as const,
                    name: layoutObj.name,
                    label: layoutObj.label,
                    bundle: layoutObj.bundle,
                    root: layoutObj.root,
                };
                let resolvedHid = layoutHid;
                if (layoutHid) {
                    setSaveState(s => ({ ...s, message: t('Saving layout...') }));
                    await Axios.put<ILayout>(`${Config.backend_uri}/layouts/${layoutHid}`, layoutPayload);
                } else {
                    setSaveState(s => ({ ...s, message: t('Creating layout...') }));
                    const created = await Axios.post<ILayout>(`${Config.backend_uri}/layouts`, layoutPayload);
                    resolvedHid = created.data?._hid?.toString();
                }
                if (!resolvedHid) {
                    throw new Error('Layout save returned no _hid');
                }
                layouts[0] = { ...main, layout: resolvedHid as unknown as typeof main.layout };
            }

            const displayToSave: IDisplay = { ...next, layouts };

            // ── Step 4: save the display ───────────────────────────────────
            setSaveState(s => ({ ...s, message: t('Saving display...') }));
            const hid = displayToSave._hid?.toString();
            const isUpdate = !!hid;
            const url = isUpdate
                ? `${Config.backend_uri}/displays/${hid}`
                : `${Config.backend_uri}/displays`;
            const res = isUpdate
                ? await Axios.put<IDisplay>(url, displayToSave)
                : await Axios.post<IDisplay>(url, displayToSave);
            setSaveState({ status: 'success', message: t('Saved.'), errors: [] });
            onComplete?.(res.data);
        } catch (e) {
            const msg = (e instanceof Error) ? e.message : String(e);
            setSaveState({ status: 'error', message: t('Save failed.'), errors: [msg] });
        }
    }, [t, onComplete]);

    const resetSave = useCallback(() => {
        setSaveState({ status: 'idle', message: '', errors: [] });
    }, []);

    return { save, saveState, resetSave };
}
