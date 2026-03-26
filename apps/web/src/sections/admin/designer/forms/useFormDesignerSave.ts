import { useState, useCallback } from 'react';
import { getUntrackedObject } from 'react-tracked';
import Axios from 'axios';
import { cloneDeep, camelCase } from 'lodash';
import Config from '../../../../Config';
import { useT } from '../../../../components/translation/Translation';
import { deepOmit, eachValueDeep, getHid, isOfType } from '../../../../utils/helper';
import { useFormDesignerState, resolveElementWithParent } from './FormDesignerContext';
import type { IEntity, IField, IFieldDocument, IFieldWidget, IValues } from 'herp-types';

export type SaveStatus = 'idle' | 'saving' | 'success' | 'error';

interface SaveState {
    status: SaveStatus;
    message: string;
    errors: string[];
}

export default function useFormDesignerSave(onComplete?: () => void) {
    const t = useT();
    const state = useFormDesignerState();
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
        const widgetsSnapshot = cloneDeep(getUntrackedObject(state.widgets) ?? state.widgets);
        const deletedWidgetHids = [...(getUntrackedObject(state.deletedWidgetHids) ?? state.deletedWidgetHids)];
        const templateLayoutHid = state.templateLayoutHid;

        // Resolve parent-child relationships (document.fields, multiple.items)
        // on the cloned data so the save produces correct nested structures
        resolveElementWithParent(elementsSnapshot, subSlotAssignments);

        // Only save fields that are actually assigned to a slot (main or sub)
        // Also include children of assigned fields (document/block sub-fields, multiple items)
        const directlyAssigned = new Set([
            ...Object.values(slotAssignments).flat(),
            ...Object.values(subSlotAssignments).flatMap(sub => Object.values(sub).flat()),
        ]);
        const assignedFieldIds = new Set(directlyAssigned);
        // Transitively include children of assigned fields
        const addChildren = (parentId: string, parentHid: string) => {
            for (const elem of elementsSnapshot) {
                if (elem.parent === parentId || elem.parent === parentHid) {
                    if (!assignedFieldIds.has(elem.id)) {
                        assignedFieldIds.add(elem.id);
                        addChildren(elem.id, elem.configuration._hid.toString());
                    }
                }
            }
        };
        for (const id of directlyAssigned) {
            const elem = elementsSnapshot.find(e => e.id === id);
            if (elem) addChildren(elem.id, elem.configuration._hid.toString());
        }

        let newFieldsOnRootLevelForEntity: Record<string, string> = {};
        let newHidLookup: Array<{ new: string; old: string }> = [];

        const hidLookup = (old: string): string => {
            const found = newHidLookup.find(entry => entry.old === old);
            return found ? found.new : old;
        };

        // Flatten slot assignments: each field gets its own slot mapping entry
        const flattenSlots = (assignments: Record<string, string[]>) =>
            Object.entries(assignments).flatMap(([slotId, fieldIds]) =>
                fieldIds.map(fieldId => {
                    const elem = elementsSnapshot.find(e => e.id === fieldId);
                    const elementHid = elem ? elem.configuration._hid.toString() : fieldId;
                    return { slotId, element: elementHid };
                })
            );

        // Clear widget layout config when NOT in 'widget' mode
        // (prevents stale layout data from being misinterpreted on reload)
        for (const [fieldHid, sub] of Object.entries(subLayouts)) {
            if (sub.layoutMode === 'widget') continue;
            const elem = elementsSnapshot.find(e => e.configuration._hid.toString() === fieldHid);
            if (!elem) continue;
            const widgetKey = `${elem.id}:input`;
            const widget = widgetsSnapshot[widgetKey];
            if (widget?.configuration?.layout) {
                const { layout: _removed, ...restConfig } = widget.configuration;
                widget.configuration = restConfig;
            }
        }

        // Save custom widget-mode sub-layouts BEFORE populating widget configs
        // (template-based widget layouts just reference the template HID, no save needed)
        const widgetModeLayoutHids: Record<string, string> = {};
        for (const [fieldHid, sub] of Object.entries(subLayouts)) {
            if (sub.layoutMode !== 'widget') continue;
            if (sub.templateLayoutHid) {
                widgetModeLayoutHids[fieldHid] = sub.templateLayoutHid;
                continue;
            }
            // Custom layout: save it and capture the HID
            const subPayload = {
                type: 'layout' as const,
                name: sub.meta.name,
                label: sub.meta.label,
                bundle: layoutMeta.bundle,
                root: sub.root,
            };
            try {
                if (sub.meta._hid) {
                    await Axios.put(`${Config.backend_uri}/layouts/${sub.meta._hid}`, subPayload);
                    widgetModeLayoutHids[fieldHid] = sub.meta._hid;
                } else {
                    const res = await Axios.post(`${Config.backend_uri}/layouts`, subPayload);
                    widgetModeLayoutHids[fieldHid] = res.data?._hid ?? '';
                }
            } catch (e) {
                errors.push(`Error saving widget layout for field`);
            }
        }

        // Pre-populate widget configurations with layout data for 'widget' mode sub-layouts
        // This must happen BEFORE widgets are saved to the API
        for (const [fieldHid, sub] of Object.entries(subLayouts)) {
            if (sub.layoutMode !== 'widget') continue;
            const elem = elementsSnapshot.find(e => e.configuration._hid.toString() === fieldHid);
            if (!elem) continue;
            const widgetKey = `${elem.id}:input`;
            const widget = widgetsSnapshot[widgetKey];
            if (!widget) continue;
            const layoutRef = widgetModeLayoutHids[fieldHid] ?? '';
            widget.configuration = {
                ...(widget.configuration ?? {}),
                layout: {
                    layout: layoutRef,
                    slots: flattenSlots(subSlotAssignments[fieldHid] ?? {}),
                },
            };
        }

        // ── 0. Save widgets ───────────────────────────────────────────
        // Create or update field widgets, then map their HIDs onto the corresponding fields
        const widgetHidByKey: Record<string, string> = {}; // key -> widget HID
        for (const [key, widget] of Object.entries(widgetsSnapshot)) {
            setSaveState(s => ({ ...s, message: t('Saving widget %widget%', { '%widget%': widget.label }) }));
            try {
                const hasExistingHid = widget._hid && widget._hid.toString().match(/^FieldWidget\.[0-9a-f]{24}$/);
                if (hasExistingHid) {
                    // Update existing widget
                    await Axios.put<IFieldWidget>(`${Config.backend_uri}/fieldWidgets/${widget._hid}`, widget);
                    widgetHidByKey[key] = widget._hid.toString();
                } else {
                    // Create new widget
                    const { _hid: _, ...widgetToCreate } = widget;
                    const created = await Axios.post<IFieldWidget>(`${Config.backend_uri}/fieldWidgets`, widgetToCreate);
                    if (created.data?._hid) {
                        widgetHidByKey[key] = created.data._hid.toString();
                    }
                }
            } catch (e) {
                errors.push(`Error saving widget "${widget.label}"`);
            }
        }

        // Apply widget HIDs to field configurations
        for (const elem of elementsSnapshot) {
            const inputKey = `${elem.id}:input`;
            const displayKey = `${elem.id}:display`;
            if (widgetHidByKey[inputKey]) {
                (elem.configuration as any).defaultInputWidget = widgetHidByKey[inputKey];
            } else if (elem.configuration.defaultInputWidget && typeof elem.configuration.defaultInputWidget === 'object') {
                // Existing widget loaded from API — use its HID
                const existingHid = (elem.configuration.defaultInputWidget as any)._hid?.toString();
                if (existingHid) {
                    (elem.configuration as any).defaultInputWidget = existingHid;
                }
            }
            if (widgetHidByKey[displayKey]) {
                (elem.configuration as any).defaultDisplayWidget = widgetHidByKey[displayKey];
            } else if (elem.configuration.defaultDisplayWidget && typeof elem.configuration.defaultDisplayWidget === 'object') {
                const existingHid = (elem.configuration.defaultDisplayWidget as any)._hid?.toString();
                if (existingHid) {
                    (elem.configuration as any).defaultDisplayWidget = existingHid;
                }
            }
        }

        // Delete old/replaced widgets
        const activeWidgetHids = new Set(Object.values(widgetHidByKey));
        for (const hid of deletedWidgetHids) {
            // Don't delete widgets that were re-created in this save
            if (activeWidgetHids.has(hid)) continue;
            try {
                await Axios.delete(`${Config.backend_uri}/fieldWidgets/${hid}`);
            } catch (e) {
                errors.push(`Error deleting old widget "${hid}"`);
            }
        }

        // ── 1. Save fields (reverse order, sub-fields first) ──────────
        // Skip fields not assigned to any slot — they were removed from the layout
        const fields = [...elementsSnapshot].filter(f => assignedFieldIds.has(f.id)).reverse();
        let hasFieldError = false;

        for (const field of fields) {
            const fieldToSave = eachValueDeep(field.configuration, (value) => {
                return typeof value === 'string' ? hidLookup(value) : value;
            });

            // Document/block fields: convert sub-field objects to HID references
            if ((fieldToSave.fieldType === 'document' || fieldToSave.fieldType === 'block') && fieldToSave.fields && typeof fieldToSave.fields === 'object') {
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

            // Multiple fields: convert items object to HID reference (only if items is a real field, not the default inline placeholder)
            if (fieldToSave.fieldType === 'multiple' && fieldToSave.items && typeof fieldToSave.items === 'object') {
                const itemsObj = fieldToSave.items as any;
                if (itemsObj._hid) {
                    const itemsHid = itemsObj._hid.toString();
                    // Only convert to reference if items has a valid field HID (real or temporary)
                    if (itemsHid.startsWith('Field') || itemsHid.startsWith('Tmp')) {
                        // If items is a document/block, also convert its sub-fields to HID references
                        if ((itemsObj.fieldType === 'document' || itemsObj.fieldType === 'block') && itemsObj.fields && typeof itemsObj.fields === 'object') {
                            const fieldsAsHids: Record<string, string> = {};
                            for (const [name, subField] of Object.entries(itemsObj.fields as Record<string, any>)) {
                                if (typeof subField === 'object' && subField?._hid) {
                                    fieldsAsHids[name] = hidLookup(subField._hid.toString());
                                } else if (typeof subField === 'string') {
                                    fieldsAsHids[name] = hidLookup(subField);
                                }
                            }
                            itemsObj.fields = fieldsAsHids;
                        }
                        fieldToSave.items = hidLookup(itemsHid);
                    } else {
                        // Default inline items (e.g. _hid: "multipleString") — strip fake _hid, keep as inline
                        delete itemsObj._hid;
                    }
                }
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
                // Don't add fields that already exist under a custom key in the entity
                const existingFieldHids = new Set(
                    Object.values(entity.data.fields ?? {}).map(v =>
                        typeof v === 'string' ? v : typeof v === 'object' && v && '_hid' in v ? (v as any)._hid.toString() : ''
                    )
                );
                const fieldsToAdd = Object.fromEntries(
                    Object.entries(newFieldsOnRootLevelForEntity).filter(([, hid]) => !existingFieldHids.has(hid))
                );
                const editEntity = {
                    ...entity.data,
                    fields: Object.fromEntries(
                        Object.entries({
                            ...entity.data.fields,
                            ...fieldsToAdd,
                        }).filter(([name]) => !deletedFieldNames.includes(name))
                    ),
                };
                await Axios.put<IEntity>(`${Config.backend_uri}/entities/${getHid(formSnapshot.entity)}`, editEntity);
            } catch (e) {
                errors.push('Error updating the entity');
            }
        }

        // ── 3. Save layout documents ──────────────────────────────────
        try {
            setSaveState(s => ({ ...s, message: t('Saving layouts') }));

            // Flatten slot assignments with hidLookup (new field HIDs are known after step 1)
            const flattenSlotsResolved = (assignments: Record<string, string[]>) =>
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
                    type: 'layout' as const,
                    name: layoutMeta.name,
                    label: layoutMeta.label,
                    bundle: layoutMeta.bundle,
                    root: rootSnapshot,
                };

                mainLayoutHid = layoutMeta._hid;
                if (mainLayoutHid) {
                    await Axios.put(`${Config.backend_uri}/layouts/${mainLayoutHid}`, mainLayoutPayload);
                } else {
                    const res = await Axios.post(`${Config.backend_uri}/layouts`, mainLayoutPayload);
                    if (res.data?._hid) {
                        mainLayoutHid = res.data._hid;
                    }
                }
            }

            // Sub-layouts: route by layoutMode (widget mode already handled before step 0)
            const subLayoutHids: Record<string, string> = {};
            for (const [fieldHid, sub] of Object.entries(subLayouts)) {
                if (sub.layoutMode === 'stack' || sub.layoutMode === 'widget') {
                    continue;
                }

                // form-override: save layout document + add to form.layouts (existing behavior)
                if (sub.templateLayoutHid) {
                    subLayoutHids[fieldHid] = sub.templateLayoutHid;
                } else {
                    const subPayload = {
                        type: 'layout' as const,
                        name: sub.meta.name,
                        label: sub.meta.label,
                        bundle: layoutMeta.bundle,
                        root: sub.root,
                    };

                    if (sub.meta._hid) {
                        await Axios.put(`${Config.backend_uri}/layouts/${sub.meta._hid}`, subPayload);
                        subLayoutHids[fieldHid] = sub.meta._hid;
                    } else {
                        const res = await Axios.post(`${Config.backend_uri}/layouts`, subPayload);
                        subLayoutHids[fieldHid] = res.data?._hid ?? '';
                    }
                }
            }

            // ── 4. Save form with layouts ─────────────────────────────
            setSaveState(s => ({ ...s, message: t('Saving the form') }));

            const layouts = [
                {
                    layout: hidLookup(mainLayoutHid ?? ''),
                    slots: flattenSlotsResolved(slotAssignments),
                },
                // Only form-override sub-layouts go into form.layouts
                ...Object.entries(subLayoutHids).map(([fieldHid, subLayoutHid]) => ({
                    layout: subLayoutHid,
                    for: hidLookup(fieldHid),
                    slots: flattenSlotsResolved(subSlotAssignments[fieldHid] ?? {}),
                })),
            ];

            const formToSave = {
                ...formSnapshot,
                entity: formSnapshot.entity._hid.toString(),
                layouts,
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
