import type { IField, IFieldDocument, IFieldTypeInformation, IForm, ILayout2Region, ISchema } from 'herp-types';
import { useCallback, useState } from 'react';
import { useDataContextById } from '../../../../app/dataContext/DataContext';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import { getHid, isOfType } from '../../../../utils/helper';
import { queryClient } from '../../../../Initializer';
import { FormDesigner2Provider, type IFormDesignerFieldConfiguration } from './FormDesigner2Context';
import FormDesigner2Ui from './FormDesigner2Ui';

const EMPTY_ROOT: ILayout2Region = {
    id: 'root',
    layout: 'stack',
    gap: 'md',
    elements: [],
};

export default function FormDesigner2() {
    const contentId = useDataContextById<{ _hid: string; contentId: string }>('contentId')?.contentId;

    if (!contentId) {
        return <LoadingConfiguration />;
    }

    return <FormDesigner2DataLoader contentId={contentId} />;
}

function FormDesigner2DataLoader({ contentId }: { contentId: string }) {
    const [reloadKey, setReloadKey] = useState(0);

    const { data: form } = useConfiguration<IForm>(`/forms/${contentId}`);
    const { data: fieldTypes } = useConfiguration<Array<IFieldTypeInformation>>('/fields/types');
    const { data: schemaResponse } = useConfiguration<{ schema: ISchema }>('/layouts2/schema');

    const handleSaveComplete = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: [`/forms/${contentId}`] }).then(() => {
            setReloadKey(k => k + 1);
        });
    }, [contentId]);

    if (!form || !fieldTypes || !schemaResponse?.schema) {
        return <LoadingConfiguration />;
    }

    // ── Parse form data into FormDesigner2 state ──────────────────────

    // Load elements from layouts2 (new format)
    let loadedElements: IFormDesignerFieldConfiguration[] = [];
    let slotAssignments: Record<string, string[]> = {};
    let subSlotAssignments: Record<string, Record<string, string[]>> = {};
    let subLayouts: Record<string, { root: ILayout2Region; meta: { name: string; label: string; _hid?: string } }> = {};
    let mainRoot = EMPTY_ROOT;
    let mainLayoutMeta = {
        name: '',
        label: '',
        bundle: form.bundle,
        _hid: undefined as string | undefined,
        template: false,
    };
    let templateLayoutHid: string | undefined;
    let templateLayoutLabel: string | undefined;

    const entityHid = form.entity?._hid?.toString() ?? '';

    if (form.layouts2 && form.layouts2.length > 0) {
        for (const l2config of form.layouts2) {
            const layout = l2config.layout;
            const isSubLayout = !!l2config.for;
            const forHid = l2config.for ? getHid(l2config.for).toString() : undefined;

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
                for (const slot of l2config.slots ?? []) {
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

                        // Add to loaded elements
                        if (!loadedElements.find(e => e.id === fieldId)) {
                            loadedElements.push({
                                id: fieldId,
                                configuration: field,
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
                };

                if (!subSlotAssignments[forHid]) {
                    subSlotAssignments[forHid] = {};
                }

                for (const slot of l2config.slots ?? []) {
                    const elementHid = typeof slot.element === 'string'
                        ? slot.element
                        : slot.element?._hid?.toString() ?? '';

                    const field = findFieldByHid(form, elementHid);
                    if (field) {
                        const fieldId = field.name;
                        if (!subSlotAssignments[forHid][slot.slotId]) {
                            subSlotAssignments[forHid][slot.slotId] = [];
                        }
                        subSlotAssignments[forHid][slot.slotId].push(fieldId);

                        if (!loadedElements.find(e => e.id === fieldId)) {
                            loadedElements.push({
                                id: fieldId,
                                configuration: field,
                                parent: forHid,
                            });
                        }
                    }
                }
            }
        }
    } else if (form.entity?.fields) {
        // Fallback: form has no layouts2 yet — load entity fields but start with empty layout
        // Fields are available but not assigned to any slots yet
    }

    // Filter loaded elements against entity fields to prevent ghost fields
    const entityFields = form.entity?.fields;
    if (entityFields && typeof entityFields === 'object') {
        const knownFieldHids = new Set<string>();
        for (const fieldDef of Object.values(entityFields as Record<string, IField>)) {
            if (!fieldDef || typeof fieldDef !== 'object') continue;
            knownFieldHids.add(fieldDef._hid.toString());
            if (fieldDef.fieldType === 'document') {
                const docFields = (fieldDef as IFieldDocument).fields;
                if (docFields && typeof docFields === 'object') {
                    for (const subField of Object.values(docFields)) {
                        if (subField && typeof subField === 'object' && '_hid' in subField) {
                            knownFieldHids.add((subField as IField)._hid.toString());
                        } else if (typeof subField === 'string') {
                            knownFieldHids.add(subField);
                        }
                    }
                }
            }
        }
        loadedElements = loadedElements.filter(elem =>
            knownFieldHids.has(elem.configuration._hid.toString())
        );
    }

    return (
        <FormDesigner2Provider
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
            <FormDesigner2Ui onSaveComplete={handleSaveComplete} />
        </FormDesigner2Provider>
    );
}

// ── Helpers ────────────────────────────────────────────────────────────

function findFieldByHid(form: IForm, hid: string): IField | undefined {
    const entityFields = form.entity?.fields;
    if (!entityFields || typeof entityFields !== 'object') return undefined;

    // Check root-level fields
    for (const field of Object.values(entityFields as Record<string, IField>)) {
        if (!field || typeof field !== 'object') continue;
        if (field._hid?.toString() === hid) return field;

        // Check sub-fields of document fields
        if (isOfType<IFieldDocument>(field, 'fieldType', 'document')) {
            const docFields = field.fields;
            if (docFields && typeof docFields === 'object') {
                for (const subField of Object.values(docFields)) {
                    if (subField && typeof subField === 'object' && '_hid' in subField) {
                        if ((subField as IField)._hid?.toString() === hid) return subField as IField;
                    }
                }
            }
        }
    }
    return undefined;
}
