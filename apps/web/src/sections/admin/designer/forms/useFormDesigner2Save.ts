import { useState, useCallback } from 'react';
import { getUntrackedObject } from 'react-tracked';
import Axios from 'axios';
import { cloneDeep, camelCase } from 'lodash';
import Config from '../../../../Config';
import { t } from '../../../../components/translation/Translation';
import { deepOmit, eachValueDeep, getHid, isOfType } from '../../../../utils/helper';
import { useFormDesigner2State } from './FormDesigner2Context';
import type { IEntity, IField, IFieldDocument, IValues } from 'herp-types';

export type SaveStatus = 'idle' | 'saving' | 'success' | 'error';

interface SaveState {
    status: SaveStatus;
    message: string;
    errors: string[];
}

export default function useFormDesigner2Save(onComplete?: () => void) {
    const state = useFormDesigner2State();
    const [saveState, setSaveState] = useState<SaveState>({
        status: 'idle',
        message: '',
        errors: [],
    });

    const save = useCallback(async () => {
        const errors: string[] = [];
        setSaveState({ status: 'saving', message: t('Saving...'), errors: [] });

        // Snapshot all state to avoid Immer proxy issues in async flow
        const formSnapshot = cloneDeep(getUntrackedObject(state.formConfiguration) ?? state.formConfiguration);
        const elementsSnapshot = cloneDeep(getUntrackedObject(state.elements) ?? state.elements);
        const rootSnapshot = cloneDeep(getUntrackedObject(state.root) ?? state.root);
        const layoutMeta = cloneDeep(getUntrackedObject(state.layoutMeta) ?? state.layoutMeta);
        const slotAssignments = cloneDeep(getUntrackedObject(state.slotAssignments) ?? state.slotAssignments);
        const subLayouts = cloneDeep(getUntrackedObject(state.subLayouts) ?? state.subLayouts);
        const subSlotAssignments = cloneDeep(getUntrackedObject(state.subSlotAssignments) ?? state.subSlotAssignments);
        const deletedFieldNames = [...(getUntrackedObject(state.deletedFieldNames) ?? state.deletedFieldNames)];
        const templateLayoutHid = state.templateLayoutHid;

        let newFieldsOnRootLevelForEntity: Record<string, string> = {};
        let newHidLookup: Array<{ new: string; old: string }> = [];

        const hidLookup = (old: string): string => {
            const found = newHidLookup.find(entry => entry.old === old);
            return found ? found.new : old;
        };

        // ── 1. Save fields (reverse order, sub-fields first) ──────────
        const fields = [...elementsSnapshot].reverse();
        let hasFieldError = false;

        for (const field of fields) {
            const fieldToSave = eachValueDeep(field.configuration, (value) => {
                return typeof value === 'string' ? hidLookup(value) : value;
            });

            // Document fields: convert sub-field objects to HID references
            if (fieldToSave.fieldType === 'document' && fieldToSave.fields && typeof fieldToSave.fields === 'object') {
                const fieldsAsHids: Record<string, string> = {};
                for (const [name, subField] of Object.entries(fieldToSave.fields as Record<string, any>)) {
                    if (typeof subField === 'object' && subField?._hid) {
                        fieldsAsHids[name] = hidLookup(subField._hid.toString());
                    } else if (typeof subField === 'string') {
                        fieldsAsHids[name] = hidLookup(subField);
                    }
                }
                fieldToSave.fields = fieldsAsHids;
            }

            // Reused bundle fields: skip create/update
            if (field.isReused) {
                if (field.parent === formSnapshot.entity._hid.toString()) {
                    newFieldsOnRootLevelForEntity[camelCase(fieldToSave.name)] = fieldToSave._hid.toString();
                }
                continue;
            }

            if (field.isNew) {
                let valuesToSend = { ...fieldToSave } as Omit<IValues, '_hid'>;
                delete valuesToSend._hid;
                try {
                    setSaveState(s => ({ ...s, message: t('Saving field %field%', { '%field%': fieldToSave.label }) }));
                    const createdField = await Axios.post<IField>(`${Config.backend_uri}/fields`, valuesToSend);
                    if (createdField.data) {
                        newHidLookup.push({ old: fieldToSave._hid.toString(), new: createdField.data._hid.toString() });
                        if (field.parent === formSnapshot.entity._hid.toString()) {
                            newFieldsOnRootLevelForEntity[camelCase(createdField.data.name)] = createdField.data._hid.toString();
                        }
                    }
                } catch (e) {
                    errors.push(`Error creating field "${fieldToSave.label}"`);
                    hasFieldError = true;
                    break;
                }
            }

            if (!field.isNew && fieldToSave._hid?.toString()) {
                setSaveState(s => ({ ...s, message: t('Updating field %field%', { '%field%': fieldToSave.label }) }));
                try {
                    await Axios.put<IField>(`${Config.backend_uri}/fields/${fieldToSave._hid.toString()}`, fieldToSave);
                } catch (e) {
                    errors.push(`Error updating field "${fieldToSave.label}"`);
                    hasFieldError = true;
                    break;
                }
            }
        }

        if (hasFieldError) {
            setSaveState({ status: 'error', message: t('Some fields could not be saved'), errors });
            return;
        }

        // ── 2. Update entity (if fields added/deleted) ────────────────
        const hasNewFields = Object.keys(newFieldsOnRootLevelForEntity).length > 0;
        const hasDeletedFields = deletedFieldNames.length > 0;
        if (hasNewFields || hasDeletedFields) {
            setSaveState(s => ({ ...s, message: t('Updating entity fields') }));
            try {
                const entity = await Axios.get<IEntity>(`${Config.backend_uri}/entities/${getHid(formSnapshot.entity)}`);
                const editEntity = {
                    ...entity.data,
                    fields: Object.fromEntries(
                        Object.entries({
                            ...entity.data.fields,
                            ...newFieldsOnRootLevelForEntity,
                        }).filter(([name]) => !deletedFieldNames.includes(name))
                    ),
                };
                await Axios.put<IEntity>(`${Config.backend_uri}/entities/${getHid(formSnapshot.entity)}`, editEntity);
            } catch (e) {
                errors.push('Error updating the entity');
            }
        }

        // ── 3. Save layout2 documents ─────────────────────────────────
        try {
            setSaveState(s => ({ ...s, message: t('Saving layouts') }));

            // Flatten slot assignments: each field gets its own slot mapping entry
            const flattenSlots = (assignments: Record<string, string[]>) =>
                Object.entries(assignments).flatMap(([slotId, fieldIds]) =>
                    fieldIds.map(fieldId => {
                        const elem = elementsSnapshot.find(e => e.id === fieldId);
                        const elementHid = elem ? hidLookup(elem.configuration._hid.toString()) : fieldId;
                        return { slotId, element: elementHid };
                    })
                );

            let mainLayoutHid: string | undefined;

            if (templateLayoutHid) {
                // Template mode: no layout is saved, just reference the template HID
                mainLayoutHid = templateLayoutHid;
            } else {
                // Custom mode: save the layout document
                const mainLayoutPayload = {
                    type: 'layout2' as const,
                    name: layoutMeta.name,
                    label: layoutMeta.label,
                    bundle: layoutMeta.bundle,
                    root: rootSnapshot,
                };

                mainLayoutHid = layoutMeta._hid;
                if (mainLayoutHid) {
                    await Axios.put(`${Config.backend_uri}/layouts2/${mainLayoutHid}`, mainLayoutPayload);
                } else {
                    const res = await Axios.post(`${Config.backend_uri}/layouts2`, mainLayoutPayload);
                    if (res.data?._hid) {
                        mainLayoutHid = res.data._hid;
                    }
                }
            }

            // Sub-layouts
            const subLayoutHids: Record<string, string> = {};
            for (const [fieldHid, sub] of Object.entries(subLayouts)) {
                const subPayload = {
                    type: 'layout2' as const,
                    name: sub.meta.name,
                    label: sub.meta.label,
                    bundle: layoutMeta.bundle,
                    root: sub.root,
                };

                if (sub.meta._hid) {
                    await Axios.put(`${Config.backend_uri}/layouts2/${sub.meta._hid}`, subPayload);
                    subLayoutHids[fieldHid] = sub.meta._hid;
                } else {
                    const res = await Axios.post(`${Config.backend_uri}/layouts2`, subPayload);
                    subLayoutHids[fieldHid] = res.data?._hid ?? '';
                }
            }

            // ── 4. Save form with layouts2 ────────────────────────────
            setSaveState(s => ({ ...s, message: t('Saving the form') }));

            const layouts2 = [
                {
                    layout: hidLookup(mainLayoutHid ?? ''),
                    slots: flattenSlots(slotAssignments),
                },
                ...Object.entries(subLayoutHids).map(([fieldHid, subLayoutHid]) => ({
                    layout: subLayoutHid,
                    for: hidLookup(fieldHid),
                    slots: flattenSlots(subSlotAssignments[fieldHid] ?? {}),
                })),
            ];

            const formToSave = {
                ...formSnapshot,
                entity: formSnapshot.entity._hid.toString(),
                layouts2,
            };

            if (!formToSave._hid) {
                await Axios.post<IValues>(`${Config.backend_uri}/forms`, formToSave);
            } else {
                await Axios.put<IValues>(`${Config.backend_uri}/forms/${formToSave._hid.toString()}`, formToSave);
            }
        } catch (e) {
            errors.push('An unexpected error occurred');
        }

        if (errors.length > 0) {
            setSaveState({ status: 'error', message: t('Some changes could not be saved'), errors });
        } else {
            setSaveState({ status: 'success', message: t('Saved your changes successfully'), errors: [] });
            onComplete?.();
        }
    }, [state, onComplete]);

    const resetSave = useCallback(() => {
        setSaveState({ status: 'idle', message: '', errors: [] });
    }, []);

    return { save, saveState, resetSave };
}
