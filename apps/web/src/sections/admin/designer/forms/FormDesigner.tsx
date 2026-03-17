import type { IField, IFieldDocument, IFieldMultiple, IFieldTypeInformation, IForm, ILayoutRegion, ISchema } from 'herp-types';
import { useCallback, useState } from 'react';
import { cloneDeep } from 'lodash';
import { useDataContextById } from '../../../../app/dataContext/DataContext';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import { getHid, isOfType } from '../../../../utils/helper';
import { queryClient } from '../../../../Initializer';
import { FormDesignerProvider, type IFormDesignerFieldConfiguration } from './FormDesignerContext';
import FormDesignerUi from './FormDesignerUi';

const ONE_COLUMN_HID = 'Layout.70866b7a6a08f4edbfecbce8';
const ONE_COLUMN_LABEL = 'One Column';
const ONE_COLUMN_ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    gap: 'md',
    elements: [{ slot: { id: 'main' } }],
};

export default function FormDesigner() {
    const contentId = useDataContextById<{ _hid: string; contentId: string }>('contentId')?.contentId;
    console.log("Content ID is", contentId);
    if (!contentId) {
        return <LoadingConfiguration />;
    }

    return <FormDesignerDataLoader contentId={contentId} />;
}

function FormDesignerDataLoader({ contentId }: { contentId: string }) {
    const [reloadKey, setReloadKey] = useState(0);

    const { data: form } = useConfiguration<IForm>(`/forms/${contentId}`);
    const { data: fieldTypes } = useConfiguration<Array<IFieldTypeInformation>>('/fields/types');
    const { data: schemaResponse } = useConfiguration<{ schema: ISchema }>('/layouts/schema');

    const handleSaveComplete = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: [`/forms/${contentId}`] }).then(() => {
            setReloadKey(k => k + 1);
        });
    }, [contentId]);

    if (!form || !fieldTypes || !schemaResponse?.schema) {
        return <LoadingConfiguration />;
    }

    // ── Parse form data into FormDesigner state ───────────────────────

    // Load elements from layouts (new format)
    let loadedElements: IFormDesignerFieldConfiguration[] = [];
    let slotAssignments: Record<string, string[]> = {};
    let subSlotAssignments: Record<string, Record<string, string[]>> = {};
    let subLayouts: Record<string, { root: ILayoutRegion; meta: { name: string; label: string; _hid?: string } }> = {};
    let mainRoot = ONE_COLUMN_ROOT;
    let mainLayoutMeta = {
        name: '',
        label: '',
        bundle: form.bundle,
        _hid: undefined as string | undefined,
        template: false,
    };
    let templateLayoutHid: string | undefined = ONE_COLUMN_HID;
    let templateLayoutLabel: string | undefined = ONE_COLUMN_LABEL;

    const entityHid = form.entity?._hid?.toString() ?? '';

    if (form.layouts && form.layouts.length > 0) {
        for (const lconfig of form.layouts) {
            const layout = lconfig.layout;
            const isSubLayout = !!lconfig.for;
            const forHid = lconfig.for ? getHid(lconfig.for).toString() : undefined;

            if (!isSubLayout) {
                // Main layout
                mainRoot = layout.root;
                mainLayoutMeta = {
                    name: layout.name,
                    label: layout.label,
                    bundle: layout.bundle,
                    _hid: layout._hid?.toString(),
                    template: layout.template ?? false,
                };

                // If the layout is a template, store its HID as template reference
                if (layout.template && layout._hid) {
                    templateLayoutHid = layout._hid.toString();
                    templateLayoutLabel = layout.label;
                }

                // Resolve slot assignments
                for (const slot of lconfig.slots ?? []) {
                    const elementHid = typeof slot.element === 'string'
                        ? slot.element
                        : slot.element?._hid?.toString() ?? '';

                    // Find field by HID and use its name as field ID
                    const field = findFieldByHid(form, elementHid);
                    if (field) {
                        const fieldId = field.name;
                        if (!slotAssignments[slot.slotId]) {
                            slotAssignments[slot.slotId] = [];
                        }
                        slotAssignments[slot.slotId].push(fieldId);

                        // Add to loaded elements (cloneDeep to break shared references
                        // between parent.fields/items and child configs — avoids
                        // Immer freeze + react-tracked proxy invariant violations)
                        if (!loadedElements.find(e => e.id === fieldId)) {
                            loadedElements.push({
                                id: fieldId,
                                configuration: cloneDeep(field),
                                parent: entityHid,
                            });
                        }
                    }
                }
            } else if (forHid) {
                // Sub-layout for document/block field
                subLayouts[forHid] = {
                    root: layout.root,
                    meta: {
                        name: layout.name,
                        label: layout.label,
                        _hid: layout._hid?.toString(),
                    },
                    ...(layout.template && layout._hid ? {
                        templateLayoutHid: layout._hid.toString(),
                        templateLayoutLabel: layout.label,
                    } : {}),
                };

                if (!subSlotAssignments[forHid]) {
                    subSlotAssignments[forHid] = {};
                }

                for (const slot of lconfig.slots ?? []) {
                    const elementHid = typeof slot.element === 'string'
                        ? slot.element
                        : slot.element?._hid?.toString() ?? '';

                    const field = findFieldByHid(form, elementHid);
                    if (field) {
                        const baseFieldId = field.name;
                        // If the same field is already loaded for a different parent
                        // (reused across sub-layouts), create a separate element entry
                        const existing = loadedElements.find(e => e.id === baseFieldId);
                        let fieldId = baseFieldId;
                        if (existing && existing.parent !== forHid) {
                            fieldId = `${baseFieldId}__${forHid}`;
                        }

                        if (!subSlotAssignments[forHid][slot.slotId]) {
                            subSlotAssignments[forHid][slot.slotId] = [];
                        }
                        subSlotAssignments[forHid][slot.slotId].push(fieldId);

                        if (!loadedElements.find(e => e.id === fieldId)) {
                            loadedElements.push({
                                id: fieldId,
                                configuration: cloneDeep(field),
                                parent: forHid,
                                isReused: existing ? true : undefined,
                            });
                        }
                    }
                }
            }
        }
    } else if (form.entity?.fields) {
        // Fallback: form has no layouts yet — load entity fields but start with empty layout
        // Fields are available but not assigned to any slots yet
    }

    // Extract multiple field items as child elements with subSlotAssignments
    for (const elem of [...loadedElements]) {
        if (elem.configuration.fieldType === 'multiple') {
            const multiField = elem.configuration as IFieldMultiple;
            const parentHid = multiField._hid.toString();
            if (multiField.items && typeof multiField.items === 'object' && '_hid' in multiField.items) {
                const itemsField = multiField.items as IField;
                const itemsId = itemsField.name;
                if (!loadedElements.find(e => e.id === itemsId)) {
                    loadedElements.push({
                        id: itemsId,
                        configuration: cloneDeep(itemsField),
                        parent: parentHid,
                    });
                }
                if (!subSlotAssignments[parentHid]) {
                    subSlotAssignments[parentHid] = {};
                }
                subSlotAssignments[parentHid]['items'] = [itemsId];

                // If items is a document/block, also extract its sub-fields
                if ((itemsField.fieldType === 'document' || itemsField.fieldType === 'block') && (itemsField as IFieldDocument).fields) {
                    const docFields = (itemsField as IFieldDocument).fields;
                    const itemsFieldHid = itemsField._hid.toString();
                    if (docFields && typeof docFields === 'object') {
                        for (const [_name, subField] of Object.entries(docFields)) {
                            if (subField && typeof subField === 'object' && '_hid' in subField) {
                                const sf = subField as IField;
                                const sfId = sf.name;
                                if (!loadedElements.find(e => e.id === sfId)) {
                                    loadedElements.push({
                                        id: sfId,
                                        configuration: cloneDeep(sf),
                                        parent: itemsFieldHid,
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Filter loaded elements against entity fields to prevent ghost fields
    const entityFields = form.entity?.fields;
    if (entityFields && typeof entityFields === 'object') {
        const knownFieldHids = new Set<string>();
        const collectFieldHids = (field: IField) => {
            knownFieldHids.add(field._hid.toString());
            if (field.fieldType === 'document' || field.fieldType === 'block') {
                const docFields = (field as IFieldDocument).fields;
                if (docFields && typeof docFields === 'object') {
                    for (const subField of Object.values(docFields)) {
                        if (subField && typeof subField === 'object' && '_hid' in subField) {
                            collectFieldHids(subField as IField);
                        } else if (typeof subField === 'string') {
                            knownFieldHids.add(subField);
                        }
                    }
                }
            }
            if (field.fieldType === 'multiple') {
                const multiItems = (field as IFieldMultiple).items;
                if (multiItems && typeof multiItems === 'object' && '_hid' in multiItems) {
                    collectFieldHids(multiItems as IField);
                } else if (typeof multiItems === 'string') {
                    knownFieldHids.add(multiItems);
                }
            }
        };
        for (const fieldDef of Object.values(entityFields as Record<string, IField>)) {
            if (!fieldDef || typeof fieldDef !== 'object') continue;
            collectFieldHids(fieldDef);
        }
        loadedElements = loadedElements.filter(elem =>
            knownFieldHids.has(elem.configuration._hid.toString())
        );
    }

    return (
        <FormDesignerProvider
            key={reloadKey}
            root={mainRoot}
            layoutMeta={mainLayoutMeta}
            subLayouts={subLayouts}
            elements={loadedElements}
            slotAssignments={slotAssignments}
            subSlotAssignments={subSlotAssignments}
            formConfiguration={form}
            fieldTypes={fieldTypes}
            layoutSchema={schemaResponse.schema}
            templateLayoutHid={templateLayoutHid}
            templateLayoutLabel={templateLayoutLabel}
        >
            <FormDesignerUi onSaveComplete={handleSaveComplete} />
        </FormDesignerProvider>
    );
}

// ── Helpers ────────────────────────────────────────────────────────────

function findFieldByHid(form: IForm, hid: string): IField | undefined {
    const entityFields = form.entity?.fields;
    if (!entityFields || typeof entityFields !== 'object') return undefined;

    const searchFields = (fields: Record<string, unknown>): IField | undefined => {
        for (const field of Object.values(fields)) {
            if (!field || typeof field !== 'object' || !('_hid' in field)) continue;
            const f = field as IField;
            if (f._hid?.toString() === hid) return f;

            // Check sub-fields of document/block fields
            if (isOfType<IFieldDocument>(f, 'fieldType', 'document') || f.fieldType === 'block') {
                const docFields = (f as IFieldDocument).fields;
                if (docFields && typeof docFields === 'object') {
                    const found = searchFields(docFields as Record<string, unknown>);
                    if (found) return found;
                }
            }

            // Check items of multiple fields
            if (f.fieldType === 'multiple') {
                const multiItems = (f as IFieldMultiple).items;
                if (multiItems && typeof multiItems === 'object' && '_hid' in multiItems) {
                    const itemsField = multiItems as IField;
                    if (itemsField._hid?.toString() === hid) return itemsField;
                    // Recurse into items if it's a document/block
                    if (itemsField.fieldType === 'document' || itemsField.fieldType === 'block') {
                        const docFields = (itemsField as IFieldDocument).fields;
                        if (docFields && typeof docFields === 'object') {
                            const found = searchFields(docFields as Record<string, unknown>);
                            if (found) return found;
                        }
                    }
                }
            }
        }
        return undefined;
    };

    return searchFields(entityFields as Record<string, unknown>);
}
