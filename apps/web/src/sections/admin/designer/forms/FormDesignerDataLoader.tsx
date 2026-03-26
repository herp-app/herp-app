import type { IField, IFieldDocument, IFieldMultiple, IFieldTypeInformation, IFieldWidget, IForm, ILayout, ILayoutRegion, ISchema } from 'herp-types';
import { useCallback, useState } from 'react';
import { cloneDeep } from 'lodash';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import { getHid, isOfType } from '../../../../utils/helper';
import { queryClient } from '../../../../Initializer';
import { FormDesignerProvider, type IFormDesignerFieldConfiguration } from './FormDesignerContext';
import { LayoutsStoreProvider, type ILayoutEmbeddedItem } from './LayoutsStore';
import FormDesignerUi from './FormDesignerUi';

const ONE_COLUMN_HID = 'Layout.70866b7a6a08f4edbfecbce8';
const ONE_COLUMN_LABEL = 'One Column';
const ONE_COLUMN_ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    gap: 'md',
    elements: [{ slot: { id: 'main' } }],
};

export default function FormDesignerDataLoader({ contentId }: { contentId: string }) {
    const [reloadKey, setReloadKey] = useState(0);

    const { data: form } = useConfiguration<IForm>(`/forms/${contentId}`);
    const { data: fieldTypes } = useConfiguration<Array<IFieldTypeInformation>>('/fields/types');
    const { data: schemaResponse } = useConfiguration<{ schema: ISchema }>('/layouts/schema');
    const { data: allLayouts } = useConfiguration<ILayout[]>('/layouts');
    const { data: allEmbedded } = useConfiguration<ILayoutEmbeddedItem[]>('/layouts/embedded');

    const handleSaveComplete = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: [`/forms/${contentId}`] }).then(() => {
            setReloadKey(k => k + 1);
        });
    }, [contentId]);

    if (!form || !fieldTypes || !schemaResponse?.schema || !allLayouts || !allEmbedded) {
        return <LoadingConfiguration />;
    }

    const layoutsByHid = new Map(allLayouts.map(l => [l._hid.toString(), l]));

    // Collect resolved widgets from the entity field tree (API resolves these at top levels).
    // Used to resolve string defaultInputWidget references on deeply nested fields.
    const widgetsByHid = new Map<string, IFieldWidget>();
    const collectWidgets = (field: IField) => {
        if (field.defaultInputWidget && typeof field.defaultInputWidget === 'object' && field.defaultInputWidget._hid) {
            widgetsByHid.set(field.defaultInputWidget._hid.toString(), field.defaultInputWidget);
        }
        if (field.defaultDisplayWidget && typeof field.defaultDisplayWidget === 'object' && field.defaultDisplayWidget._hid) {
            widgetsByHid.set(field.defaultDisplayWidget._hid.toString(), field.defaultDisplayWidget);
        }
        if ((field.fieldType === 'document' || field.fieldType === 'block') && (field as IFieldDocument).fields) {
            for (const sf of Object.values((field as IFieldDocument).fields ?? {})) {
                if (sf && typeof sf === 'object' && '_hid' in sf) collectWidgets(sf as IField);
            }
        }
        if (field.fieldType === 'multiple' && (field as IFieldMultiple).items) {
            const items = (field as IFieldMultiple).items;
            if (items && typeof items === 'object' && '_hid' in items) collectWidgets(items as IField);
        }
    };
    if (form.entity?.fields) {
        for (const f of Object.values(form.entity.fields as Record<string, IField>)) {
            if (f && typeof f === 'object') collectWidgets(f);
        }
    }

    // ── Parse form data into FormDesigner state ───────────────────────

    // Load elements from layouts (new format)
    let loadedElements: IFormDesignerFieldConfiguration[] = [];
    let slotAssignments: Record<string, string[]> = {};
    let subSlotAssignments: Record<string, Record<string, string[]>> = {};
    let subLayouts: Record<string, { root: ILayoutRegion; meta: { name: string; label: string; _hid?: string }; templateLayoutHid?: string; templateLayoutLabel?: string; layoutMode: 'stack' | 'widget' | 'form-override' }> = {};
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

                if (layout.template && layout._hid) {
                    // Template layout: store its HID as template reference
                    templateLayoutHid = layout._hid.toString();
                    templateLayoutLabel = layout.label;
                } else {
                    // Custom layout: clear template defaults
                    templateLayoutHid = undefined;
                    templateLayoutLabel = undefined;
                }

                // Resolve slot assignments
                for (const slot of lconfig.slots ?? []) {
                    const elementHid = typeof slot.element === 'string'
                        ? slot.element
                        : slot.element?._hid?.toString() ?? '';

                    // Embedded layouts: store their HID directly in slot assignments
                    if (elementHid.startsWith('LayoutEmbedded')) {
                        if (!slotAssignments[slot.slotId]) {
                            slotAssignments[slot.slotId] = [];
                        }
                        slotAssignments[slot.slotId].push(elementHid);
                        continue;
                    }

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
                    layoutMode: 'form-override',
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

    // Extract multiple field items and document/block sub-fields recursively.
    // Use a queue so deeply nested structures (multiple → document → multiple → …) are fully extracted.
    const extractionQueue = [...loadedElements];
    const extracted = new Set(loadedElements.map(e => e.id));
    while (extractionQueue.length > 0) {
        const elem = extractionQueue.shift()!;

        if (elem.configuration.fieldType === 'multiple') {
            const multiField = elem.configuration as IFieldMultiple;
            const parentHid = multiField._hid.toString();

            // Resolve items — may be a resolved object or a string HID reference
            let itemsField: IField | undefined;
            if (multiField.items && typeof multiField.items === 'object' && '_hid' in multiField.items) {
                itemsField = multiField.items as IField;
            } else if (typeof multiField.items === 'string') {
                itemsField = findFieldByHid(form, multiField.items);
            }

            if (itemsField) {
                const itemsId = itemsField.name;
                if (!extracted.has(itemsId)) {
                    extracted.add(itemsId);
                    const newElem: IFormDesignerFieldConfiguration = {
                        id: itemsId,
                        configuration: cloneDeep(itemsField),
                        parent: parentHid,
                    };
                    loadedElements.push(newElem);
                    extractionQueue.push(newElem);
                }
                if (!subSlotAssignments[parentHid]) {
                    subSlotAssignments[parentHid] = {};
                }
                subSlotAssignments[parentHid]['items'] = [itemsId];
            }
        }

        if (elem.configuration.fieldType === 'document' || elem.configuration.fieldType === 'block') {
            const docFields = (elem.configuration as IFieldDocument).fields;
            const docHid = elem.configuration._hid.toString();
            if (docFields && typeof docFields === 'object') {
                for (const [_name, subField] of Object.entries(docFields)) {
                    if (subField && typeof subField === 'object' && '_hid' in subField) {
                        const sf = subField as IField;
                        const sfId = sf.name;
                        if (!extracted.has(sfId)) {
                            extracted.add(sfId);
                            const newElem: IFormDesignerFieldConfiguration = {
                                id: sfId,
                                configuration: cloneDeep(sf),
                                parent: docHid,
                            };
                            loadedElements.push(newElem);
                            extractionQueue.push(newElem);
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

    // Detect widget-based layouts and stack fallback for document/block fields.
    // Use index-based loop so newly added elements (from widget slot resolution) are also processed.
    for (let i = 0; i < loadedElements.length; i++) {
        const elem = loadedElements[i];
        if (elem.configuration.fieldType !== 'document' && elem.configuration.fieldType !== 'block') continue;
        const fieldHid = elem.configuration._hid.toString();
        // Skip if already loaded as a form-override sub-layout
        if (subLayouts[fieldHid]) continue;

        // Resolve defaultInputWidget — may be a resolved object or a string HID reference
        let widget: IFieldWidget | string | undefined = elem.configuration.defaultInputWidget;
        if (typeof widget === 'string') {
            const resolved = widgetsByHid.get(widget);
            if (resolved) {
                widget = resolved;
                elem.configuration.defaultInputWidget = resolved as IFieldWidget;
            }
        }
        if (widget && typeof widget === 'object' && widget.configuration?.layout) {
            const wLayout = widget.configuration.layout as { layout?: unknown; slots?: Array<{ slotId: string; element: unknown }>; root?: ILayoutRegion };
            const layoutRef = wLayout.layout;
            if (layoutRef && wLayout.slots) {
                // Resolve the layout reference — either a string HID or an already-populated object
                const resolvedHid = typeof layoutRef === 'string' ? layoutRef
                    : (typeof layoutRef === 'object' && layoutRef !== null && '_hid' in (layoutRef as any)) ? (layoutRef as any)._hid?.toString()
                    : undefined;
                const fullLayout = resolvedHid ? layoutsByHid.get(resolvedHid) : undefined;
                const resolvedRoot = fullLayout?.root ?? ONE_COLUMN_ROOT;

                subLayouts[fieldHid] = {
                    root: resolvedRoot,
                    meta: { name: `${elem.configuration.name}Layout`, label: `${elem.configuration.label} Layout` },
                    ...(resolvedHid && fullLayout?.template ? {
                        templateLayoutHid: resolvedHid,
                        templateLayoutLabel: fullLayout?.label,
                    } : {}),
                    layoutMode: 'widget',
                };

                if (!subSlotAssignments[fieldHid]) {
                    subSlotAssignments[fieldHid] = {};
                }
                for (const slot of wLayout.slots) {
                    const elementHid = typeof slot.element === 'string'
                        ? slot.element
                        : (slot.element as any)?._hid?.toString() ?? '';
                    const slotField = findFieldByHid(form, elementHid);
                    if (slotField) {
                        if (!subSlotAssignments[fieldHid][slot.slotId]) {
                            subSlotAssignments[fieldHid][slot.slotId] = [];
                        }
                        const sfId = slotField.name;
                        subSlotAssignments[fieldHid][slot.slotId].push(sfId);

                        if (!loadedElements.find(e => e.id === sfId)) {
                            loadedElements.push({
                                id: sfId,
                                configuration: cloneDeep(slotField),
                                parent: fieldHid,
                            });
                        }
                    }
                }
                continue;
            }
        }

        // Stack fallback: no widget layout → all sub-fields stacked in one column
        const docFields = (elem.configuration as IFieldDocument).fields;
        if (!docFields || typeof docFields !== 'object') continue;

        subLayouts[fieldHid] = {
            root: ONE_COLUMN_ROOT,
            meta: { name: `${elem.configuration.name}Layout`, label: `${elem.configuration.label} Layout` },
            templateLayoutHid: ONE_COLUMN_HID,
            templateLayoutLabel: ONE_COLUMN_LABEL,
            layoutMode: 'stack',
        };

        if (!subSlotAssignments[fieldHid]) {
            subSlotAssignments[fieldHid] = {};
        }
        subSlotAssignments[fieldHid]['main'] = [];

        for (const [_name, subField] of Object.entries(docFields)) {
            if (!subField || typeof subField !== 'object' || !('_hid' in subField)) continue;
            const sf = subField as IField;
            const sfId = sf.name;
            subSlotAssignments[fieldHid]['main'].push(sfId);

            if (!loadedElements.find(e => e.id === sfId)) {
                loadedElements.push({
                    id: sfId,
                    configuration: cloneDeep(sf),
                    parent: fieldHid,
                });
            }
        }
    }

    return (
        <LayoutsStoreProvider layouts={allLayouts} embedded={allEmbedded}>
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
        </LayoutsStoreProvider>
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
