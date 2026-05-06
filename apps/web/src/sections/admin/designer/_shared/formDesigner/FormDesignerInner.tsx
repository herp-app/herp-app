import type { IEntity, IField, IForm, ILayout, ILayoutConfiguration, ISchema, IValues } from 'herp-types';
import { Box, Typography } from '@mui/material';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useConfiguration from '../../../../../utils/useConfiguration';
import { isEqual } from 'lodash';
import { useChange, useChanges, useDesignerSave } from '../DesignerSave';
import type { SaveAction } from '../DesignerSaveModal';
import { useHistory } from '../HistoryProvider';
import getFieldDataEmpty, { type FieldTypes } from '../../../fields/fieldsEmptyData';
import { useSelection } from '../SelectionContext';
import LayoutDesigner from '../LayoutDesigner';
import ElementPlacer, { type ElementPlacerAction } from '../ElementPlacer';
import { FieldChip } from './FieldChip';
import { FormDesignerEditor } from './FormDesignerEditor';
import { FormSync } from './FormSync';
import type { EmbeddedLayout, PlacedField } from './types';

/** History module id for the layout-choice state. Distinct from
 *  LayoutDesigner's and ElementPlacer's modules so a Switch entry doesn't
 *  collide with their internal edit entries in the shared past/future stack. */
const LAYOUT_CHOICE_MODULE_ID = 'formDesigner.layoutChoice';

/**
 * Loads form-derived data, builds initial placements, wires the custom
 * palette-drop handler that distinguishes existing-field / new-field /
 * embedded-layout drops, and mounts the LayoutDesigner + ElementPlacer
 * stack with FormDesignerEditor as the editor UI.
 */
export function FormDesignerInner({
    form, saveActions,
}: {
    form: IForm;
    saveActions?: SaveAction[];
}) {
    const { pushChange } = useDesignerSave();
    const { setSelection } = useSelection();
    const history = useHistory();

    // Resolve the main layout (the one without a `for` qualifier).
    const mainConfig = useMemo<ILayoutConfiguration | undefined>(() => {
        if (!form.layouts) return undefined;
        return form.layouts.find((l) => !l.for);
    }, [form.layouts]);

    const mainLayout = mainConfig?.layout;

    // All layouts — used for the LayoutChooser modal (templates filtered
    // client-side via `template === true`).
    const layoutsQuery = useConfiguration<ILayout[]>('/layouts');
    const allLayouts = useMemo<ILayout[]>(() => layoutsQuery.data ?? [], [layoutsQuery.data]);
    const templates = useMemo<ILayout[]>(() => allLayouts.filter((l) => l.template), [allLayouts]);

    // Currently displayed layout — initialized from the form's main layout
    // and swappable via the LayoutChooser. Changing it remounts LayoutDesigner
    // (its `key` is keyed off `hid`), and ElementPlacer remaps slot
    // assignments to the new slot ids automatically (REMAP_SLOTS).
    const [chosenLayout, setChosenLayout] = useState<ILayout | undefined>(mainLayout);
    const chosenLayoutHid = chosenLayout?._hid ? String(chosenLayout._hid) : undefined;
    const chosenIsTemplate = !!chosenLayout?.template;

    // History wiring for layout choice. The setter is what `undo`/`redo`
    // calls to restore a previous/next layout — bypasses the wrapped setter
    // (no recursive push). The wrapped setter pushes the snapshot then
    // applies. `chosenLayoutRef` lets the wrapped setter read the latest
    // value without re-creating the callback on every chosenLayout change.
    const chosenLayoutRef = useRef(chosenLayout);
    chosenLayoutRef.current = chosenLayout;
    useEffect(() => {
        return history.registerSetter(LAYOUT_CHOICE_MODULE_ID, (incoming) => {
            setChosenLayout(incoming as ILayout | undefined);
        });
    }, [history]);
    const setChosenLayoutWithHistory = useCallback((next: ILayout | undefined) => {
        const prev = chosenLayoutRef.current;
        if (prev === next) return;
        history.push({
            moduleId: LAYOUT_CHOICE_MODULE_ID,
            prevState: prev,
            nextState: next,
            label: next?.label ? `Switch to layout "${next.label}"` : 'Switch layout',
        });
        setChosenLayout(next);
    }, [history]);

    // Entity fields keyed by hid for lookup. Drives both the palette and the
    // initial placement seed.
    const fieldsByHid = useMemo<Record<string, IField>>(() => {
        const out: Record<string, IField> = {};
        const fields = (form.entity?.fields ?? {}) as ISchema;
        for (const field of Object.values(fields)) {
            if (!field || typeof field !== 'object') continue;
            const fHid = String((field as IField)._hid ?? '');
            if (fHid) out[fHid] = field as IField;
        }
        return out;
    }, [form.entity?.fields]);

    const entityFields = useMemo<IField[]>(() => Object.values(fieldsByHid), [fieldsByHid]);

    // Embedded layouts (microservice / custom URL drop-ins) — resolved from
    // `/layouts/embedded`. Identified later in the layout via `LayoutEmbedded.*`
    // hid prefix; FieldChip renders these specially.
    const embeddedQuery = useConfiguration<EmbeddedLayout[]>('/layouts/embedded');
    const embeddedItems = useMemo<EmbeddedLayout[]>(() => embeddedQuery.data ?? [], [embeddedQuery.data]);
    const embeddedByHid = useMemo<Record<string, EmbeddedLayout>>(() => {
        const out: Record<string, EmbeddedLayout> = {};
        for (const e of embeddedItems) {
            out[String(e._hid)] = e;
        }
        return out;
    }, [embeddedItems]);

    // Live entity — overlay any pending DesignerSave update so name-collision
    // checks for new fields see freshly-added field names this session.
    const entityHid = String(form.entity._hid);
    const entityChange = useChange('entity', entityHid);
    const liveEntityFields = useMemo<ISchema>(() => {
        if (entityChange?.kind === 'update') {
            const data = entityChange.data as IEntity;
            return (data.fields ?? {}) as ISchema;
        }
        return (form.entity.fields ?? {}) as ISchema;
    }, [entityChange, form.entity.fields]);

    // Entity-fields auto-sync: keep `entity.fields` keyed by each pending
    // new field's *current* name. The entity record uses the field's name
    // as its key; if FieldEdit renames the field (or the machine-name widget
    // auto-slugs from a label edit), we re-key here so the entity reference
    // stays in step with the field doc. Without this, the entity record
    // would still point under the original name (e.g. `newField`) and save
    // would persist a mismatched reference.
    const allChanges = useChanges();
    const newFieldNamesByHid = useMemo<Record<string, string>>(() => {
        const out: Record<string, string> = {};
        for (const change of allChanges) {
            if (change.type !== 'field' || change.op.kind !== 'create') continue;
            const data = change.op.data as { name?: unknown };
            const name = typeof data.name === 'string' ? data.name : undefined;
            if (name) out[change.op.tempHid] = name;
        }
        return out;
    }, [allChanges]);
    const expectedEntityFields = useMemo<ISchema>(() => {
        const base = (form.entity.fields ?? {}) as ISchema;
        const out: ISchema = { ...base };
        for (const [tempHid, name] of Object.entries(newFieldNamesByHid)) {
            out[name] = tempHid as unknown as IField;
        }
        return out;
    }, [form.entity.fields, newFieldNamesByHid]);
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

    // Custom palette-drop handler. Three branches:
    //  - Embedded layout: place by real hid, no creates.
    //  - New field (`isNew`): create field + entity update + place + select.
    //  - Existing field: default placement from the activeData payload.
    const placedCounterRef = useRef(0);
    const handlePaletteDrop = useCallback((
        activeData: Record<string, unknown>,
        slotId: string,
        index: number | undefined,
        dispatch: (action: ElementPlacerAction) => void,
    ) => {
        if (activeData.isEmbedded) {
            const embeddedHid = String(activeData.embeddedHid ?? '');
            if (!embeddedHid) return;
            const placedId = `placed-embedded-${++placedCounterRef.current}`;
            dispatch({
                type: 'PLACED_SET',
                element: { id: placedId, fieldHid: embeddedHid, label: activeData.label as string | undefined },
            } as ElementPlacerAction);
            dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: placedId, index });
            return;
        }

        if (activeData.isNew) {
            const fieldType = activeData.fieldType as FieldTypes;
            const baseField = getFieldDataEmpty(fieldType, form.bundle);
            if (!baseField) return;

            // Pick a unique field name across already-defined entity fields.
            const existingNames = new Set(Object.keys(liveEntityFields));
            let uniqueName = baseField.name;
            let suffix = 1;
            while (existingNames.has(uniqueName)) {
                suffix++;
                uniqueName = `${baseField.name}${suffix}`;
            }

            const tempHid = `__tmp_field_${Math.floor(Math.random() * 1e9).toString(36)}`;
            const newField = {
                ...baseField,
                _hid: tempHid,
                name: uniqueName,
                label: suffix > 1 ? `${baseField.label} ${suffix}` : baseField.label,
            } as IField;

            // 1. Push the new field document. The entity-fields auto-sync
            //    effect picks this up and updates the entity reference under
            //    the field's current name (so subsequent renames re-key it).
            pushChange({
                type: 'field',
                op: { kind: 'create', tempHid, data: newField as unknown as IValues },
            });

            // 2. Place on the layout slot.
            const placedId = `placed-new-${++placedCounterRef.current}`;
            dispatch({
                type: 'PLACED_SET',
                element: { id: placedId, fieldHid: tempHid, label: newField.label },
            } as ElementPlacerAction);
            dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: placedId, index });

            // 3. Open FieldEdit so the user can configure the new field.
            setSelection({ fieldHid: tempHid });
            return;
        }

        // Existing field — default placement (create new placed element from
        // activeData payload, assign to slot at the given index).
        const id = `placed-${++placedCounterRef.current}`;
        const { type: _t, isNew: _n, fieldType: _ft, isEmbedded: _ie, embeddedHid: _eh, ...rest } = activeData;
        dispatch({
            type: 'PLACED_SET',
            element: { id, ...(rest as object) },
        } as ElementPlacerAction);
        dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: id, index });
    }, [form.bundle, form.entity, entityHid, entityChange, liveEntityFields, pushChange, setSelection]);

    // Seed placed elements + slot assignments from the form's saved layout.
    // Each slot mapping becomes one PlacedField; multiple slots referencing
    // the same field create independent placements.
    const { initialElements, initialSlotAssignments } = useMemo(() => {
        const elements: PlacedField[] = [];
        const assignments: Record<string, string[]> = {};
        if (!mainConfig?.slots) return { initialElements: elements, initialSlotAssignments: assignments };

        let counter = 0;
        for (const slot of mainConfig.slots) {
            const fieldHid = typeof slot.element === 'object'
                ? String((slot.element as { _hid?: unknown })._hid ?? '')
                : String(slot.element ?? '');
            if (!fieldHid) continue;
            const field = fieldsByHid[fieldHid];
            const embedded = embeddedByHid[fieldHid];
            const id = `placed-${++counter}`;
            elements.push({
                id,
                fieldHid,
                label: field?.label ?? embedded?.label,
            });
            (assignments[slot.slotId] ??= []).push(id);
        }
        return { initialElements: elements, initialSlotAssignments: assignments };
    }, [mainConfig, fieldsByHid, embeddedByHid]);

    if (!chosenLayout) {
        return (
            <Box sx={{ p: 4 }}>
                <Typography variant="body2" color="text.secondary">
                    Form has no main layout to edit.
                </Typography>
            </Box>
        );
    }

    return (
        <LayoutDesigner hid={chosenLayoutHid} data={chosenLayout}>
            <ElementPlacer<PlacedField>
                initialElements={initialElements}
                initialSlotAssignments={initialSlotAssignments}
                renderElement={(el) => (
                    <FieldChip
                        placement={el}
                        field={fieldsByHid[el.fieldHid]}
                        embedded={embeddedByHid[el.fieldHid]}
                    />
                )}
                onPaletteDrop={handlePaletteDrop}
            >
                <FormSync
                    form={form}
                    formHid={String(form._hid)}
                    entityHid={entityHid}
                    chosenLayoutHid={chosenLayoutHid}
                />
                <FormDesignerEditor
                    entityFields={entityFields}
                    bundle={form.bundle}
                    formLabel={form.label}
                    embeddedItems={embeddedItems}
                    templates={templates}
                    currentTemplateHid={chosenIsTemplate ? chosenLayoutHid : undefined}
                    onSelectTemplate={(template) => setChosenLayoutWithHistory(template)}
                    onSelectCustom={() => setChosenLayoutWithHistory(mainLayout)}
                    saveActions={saveActions}
                />
            </ElementPlacer>
        </LayoutDesigner>
    );
}
