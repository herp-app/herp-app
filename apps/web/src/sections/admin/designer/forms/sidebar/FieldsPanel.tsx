import type { IFormDesignerFieldConfiguration } from '../FormDesignerContext';
import type { IField, IFieldDocument, IFieldMultiple, IFieldTypeInformation } from 'herp-types';
import type { FieldTypes } from '../../../fields/fieldsEmptyData';
import { useMemo, useState } from 'react';
import { Box, IconButton, InputAdornment, Tab, Tabs, TextField, Tooltip, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SearchIcon from '@mui/icons-material/Search';
import { useDraggable } from '@dnd-kit/core';
import WebIcon from '@mui/icons-material/Web';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import getFieldDataEmpty from '../../../fields/fieldsEmptyData';
import { useFormDesignerState, useFormDesignerDispatch, SYSTEM_FIELD_NAMES } from '../FormDesignerContext';
import { getHid } from '../../../../../utils/helper';
import { useLayoutsStore, type ILayoutEmbeddedItem } from '../LayoutsStore';

const HIDDEN_FIELD_NAMES = ['deleted'];

// ── Resolver: flatten entity fields, tagging subfields with parentHid ──

interface ResolvedEntityField {
    id: string;
    configuration: IField;
    parentHid?: string; // undefined = top-level entity field
}

function resolveEntityFields(entityFields: Record<string, unknown> | undefined): ResolvedEntityField[] {
    if (!entityFields || typeof entityFields !== 'object') return [];
    const result: ResolvedEntityField[] = [];
    const seenHids = new Set<string>();

    const pushField = (f: IField, parentHid?: string): string | null => {
        const hid = f._hid.toString();
        if (seenHids.has(hid)) return null;
        seenHids.add(hid);
        result.push({ id: f.name, configuration: f, parentHid });
        return hid;
    };

    const walk = (fields: Record<string, unknown>, parentHid?: string) => {
        for (const value of Object.values(fields)) {
            if (!value || typeof value !== 'object' || !('_hid' in value)) continue;
            const f = value as IField;
            const fieldHid = pushField(f, parentHid);
            if (!fieldHid) continue; // already seen

            // Recurse into document/block subfields
            if (f.fieldType === 'document' || f.fieldType === 'block') {
                const docFields = (f as IFieldDocument).fields;
                if (docFields && typeof docFields === 'object') {
                    walk(docFields as Record<string, unknown>, fieldHid);
                }
            }
            // Recurse into multiple field items
            if (f.fieldType === 'multiple') {
                const items = (f as IFieldMultiple).items;
                if (items && typeof items === 'object' && '_hid' in items) {
                    const itemsField = items as IField;
                    const itemsHid = pushField(itemsField, fieldHid);
                    if (itemsHid && (itemsField.fieldType === 'document' || itemsField.fieldType === 'block')) {
                        const docFields = (itemsField as IFieldDocument).fields;
                        if (docFields && typeof docFields === 'object') {
                            walk(docFields as Record<string, unknown>, itemsHid);
                        }
                    }
                }
            }
        }
    };

    walk(entityFields);
    return result;
}

// ── Helpers ────────────────────────────────────────────────────────────

function sortByLabel<T extends { configuration: { label?: string } }>(items: T[]): T[] {
    return [...items].sort((a, b) =>
        (a.configuration.label ?? '').localeCompare(b.configuration.label ?? ''),
    );
}

function matchesSearch(label: string | undefined, search: string): boolean {
    if (!search) return true;
    return (label ?? '').toLowerCase().includes(search.toLowerCase());
}

/**
 * Build a set of field HIDs that have at least one unassigned descendant.
 * Used to keep parent fields visible (but disabled) when their children aren't all placed yet.
 */
function buildParentsWithUnassignedChildren(
    allFields: ResolvedEntityField[],
    assignedFieldIds: Set<string>,
): Set<string> {
    const result = new Set<string>();
    for (const f of allFields) {
        if (!f.parentHid) continue;
        if (!assignedFieldIds.has(f.id) && !HIDDEN_FIELD_NAMES.includes(f.id)) {
            // This field is unassigned — mark all ancestors
            let parentHid: string | undefined = f.parentHid;
            while (parentHid) {
                if (result.has(parentHid)) break; // already propagated
                result.add(parentHid);
                const parent = allFields.find(p => p.configuration._hid.toString() === parentHid);
                parentHid = parent?.parentHid;
            }
        }
    }
    return result;
}

export default function FieldsPanel() {
    const { activeSubLayout } = useFormDesignerState();
    const [subTab, setSubTab] = useState<0 | 1>(0);
    const [search, setSearch] = useState('');

    return (
        <Box>
            {activeSubLayout && <SubLayoutBreadcrumb />}
            <Tabs
                value={subTab}
                onChange={(_, v) => setSubTab(v)}
                variant="fullWidth"
                sx={{ minHeight: 32, mb: 1, '& .MuiTab-root': { minHeight: 32, py: 0.5, fontSize: '0.75rem' } }}
            >
                <Tab label={<T>Existing</T>} value={0} />
                <Tab label={<T>New</T>} value={1} />
            </Tabs>

            <TextField
                size="small"
                placeholder="Search fields…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                fullWidth
                slotProps={{
                    input: {
                        startAdornment: (
                            <InputAdornment position="start">
                                <SearchIcon sx={{ fontSize: 16, color: 'text.disabled' }} />
                            </InputAdornment>
                        ),
                        sx: { fontSize: '0.8rem', py: 0 },
                    },
                }}
                sx={{ mb: 1 }}
            />

            {subTab === 0 && (activeSubLayout ? <SubFieldsList search={search} /> : <ExistingFieldsList search={search} />)}
            {subTab === 1 && <NewFieldsList search={search} />}

        </Box>
    );
}

function ExistingFieldsList({ search }: { search: string }) {
    const { formConfiguration, slotAssignments, subSlotAssignments } = useFormDesignerState();

    // All assigned field ids (main slots + all sub-slots)
    const assignedFieldIds = useMemo(() => {
        const ids = new Set(Object.values(slotAssignments).flat());
        for (const subSlots of Object.values(subSlotAssignments)) {
            for (const fieldIds of Object.values(subSlots)) {
                for (const id of fieldIds) ids.add(id);
            }
        }
        return ids;
    }, [slotAssignments, subSlotAssignments]);

    // Resolve all entity fields (flat list with parentHid tags)
    const allResolved = useMemo(
        () => resolveEntityFields(formConfiguration.entity?.fields as Record<string, unknown> | undefined),
        [formConfiguration],
    );

    // Build grouped tree: top-level fields sorted, each with sorted children underneath
    const grouped = useMemo(() => {
        const topLevel = allResolved.filter(f => !f.parentHid);
        const byParent = new Map<string, ResolvedEntityField[]>();
        for (const f of allResolved) {
            if (f.parentHid) {
                const list = byParent.get(f.parentHid) ?? [];
                list.push(f);
                byParent.set(f.parentHid, list);
            }
        }

        const result: Array<ResolvedEntityField & { depth: number }> = [];
        const addWithChildren = (field: ResolvedEntityField, depth: number) => {
            result.push({ ...field, depth });
            const children = byParent.get(field.configuration._hid.toString());
            if (children) {
                const sorted = [...children].sort((a, b) =>
                    (a.configuration.label ?? '').localeCompare(b.configuration.label ?? ''),
                );
                for (const child of sorted) {
                    addWithChildren(child, depth + 1);
                }
            }
        };

        const sortedTop = [...topLevel].sort((a, b) =>
            (a.configuration.label ?? '').localeCompare(b.configuration.label ?? ''),
        );
        for (const field of sortedTop) {
            addWithChildren(field, 0);
        }
        return result;
    }, [allResolved]);

    // Determine which assigned parents still have unassigned children
    const parentsWithUnassigned = useMemo(
        () => buildParentsWithUnassignedChildren(allResolved, assignedFieldIds),
        [allResolved, assignedFieldIds],
    );

    // Filter: show unassigned fields + assigned parents that have unassigned children (disabled)
    const visible = grouped
        .filter(f => {
            if (HIDDEN_FIELD_NAMES.includes(f.id)) return false;
            if (!matchesSearch(f.configuration.label, search)) return false;
            return true;
        })
        .map(f => {
            const isAssigned = assignedFieldIds.has(f.id);
            const hid = f.configuration._hid.toString();
            const hasUnassignedChildren = parentsWithUnassigned.has(hid);
            // Show assigned parents as disabled if they have unassigned descendants
            if (isAssigned && !hasUnassignedChildren) return null;
            return { ...f, disabled: isAssigned };
        })
        .filter((f): f is NonNullable<typeof f> => f !== null);

    // Bundle fields
    const bundleFilter = JSON.stringify({ fields: { bundle: { $eq: formConfiguration.bundle } } });
    const { data: bundleFieldsResponse } = useConfiguration<{ data: Array<IField>; length: number }>(
        `/fields?filter=${encodeURIComponent(bundleFilter)}`
    );

    const entityFieldNames = useMemo(
        () => new Set(allResolved.map(f => f.configuration.name)),
        [allResolved],
    );
    const bundleFieldItems = (bundleFieldsResponse?.data ?? [])
        .filter(f => !entityFieldNames.has(f.name))
        .filter(f => !HIDDEN_FIELD_NAMES.includes(f.name))
        .filter(f => !SYSTEM_FIELD_NAMES.includes(f.name))
        .filter(f => !assignedFieldIds.has(f.name))
        .filter(f => matchesSearch(f.label, search))
        .map(f => ({ id: f.name, configuration: f, isReused: true as const }));
    const sortedBundleFields = sortByLabel(bundleFieldItems);

    return (
        <Box>
            <Typography variant="overline" sx={{ px: 0.5, display: 'block' }}>
                <T>Entity Fields</T>
            </Typography>
            {visible.length === 0 && (
                <Box sx={{ p: 1, color: 'text.secondary', fontSize: '0.8rem' }}>
                    <T>{search ? 'No matching fields.' : 'All fields are used in the form.'}</T>
                </Box>
            )}
            {visible.map(field => (
                <FieldDraggable key={field.id} field={field} depth={field.depth} disabled={field.disabled} />
            ))}

            <Typography variant="overline" sx={{ px: 0.5, pt: 1.5, display: 'block' }}>
                <T>Fields in Bundle</T>
            </Typography>
            {sortedBundleFields.length === 0 && (
                <Box sx={{ p: 1, color: 'text.secondary', fontSize: '0.8rem' }}>
                    <T>{search ? 'No matching fields.' : 'No additional fields available.'}</T>
                </Box>
            )}
            {sortedBundleFields.map(field => (
                <FieldDraggable
                    key={field.configuration._hid.toString()}
                    field={field}
                />
            ))}

            <EmbeddedList search={search} assignedIds={assignedFieldIds} />
        </Box>
    );
}

// ── Breadcrumb for sub-layout context ─────────────────────────────────

function SubLayoutBreadcrumb() {
    const { activeSubLayout, elements } = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();

    const parentElement = elements.find(
        e => e.configuration._hid.toString() === activeSubLayout || e.id === activeSubLayout,
    );
    const label = parentElement?.configuration?.label ?? activeSubLayout;

    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
            <Tooltip title="Back to form fields">
                <IconButton size="small" onClick={() => dispatch({ type: 'SET_ACTIVE_SUB_LAYOUT', fieldHid: undefined })}>
                    <ArrowBackIcon fontSize="small" />
                </IconButton>
            </Tooltip>
            <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>
                {label}
            </Typography>
        </Box>
    );
}

// ── Sub-fields list (shown when editing a document/block sub-layout) ──

function SubFieldsList({ search }: { search: string }) {
    const { activeSubLayout, elements, subSlotAssignments, formConfiguration } = useFormDesignerState();

    // Recursively collect all assigned field IDs from this sub-layout and nested sub-layouts
    const assignedFieldIds = useMemo(() => {
        if (!activeSubLayout) return new Set<string>();
        const ids = new Set<string>();
        const collectFromSubSlots = (parentHid: string) => {
            const slots = subSlotAssignments[parentHid];
            if (!slots) return;
            for (const fieldIds of Object.values(slots)) {
                for (const id of fieldIds) {
                    if (ids.has(id)) continue;
                    ids.add(id);
                    // Find this element's HID to recurse into its sub-slots
                    const elem = elements.find(e => e.id === id);
                    if (elem) {
                        collectFromSubSlots(elem.configuration._hid.toString());
                    }
                }
            }
        };
        collectFromSubSlots(activeSubLayout);
        return ids;
    }, [activeSubLayout, subSlotAssignments, elements]);

    // Find the parent document/block element
    const parentElement = elements.find(
        e => e.configuration._hid.toString() === activeSubLayout || e.id === activeSubLayout,
    );

    // Get all descendants of the active sub-layout from the resolver
    const allResolved = useMemo(
        () => resolveEntityFields(formConfiguration.entity?.fields as Record<string, unknown> | undefined),
        [formConfiguration],
    );

    // Collect all resolved fields that descend from activeSubLayout (any depth)
    const subFieldsResolved = useMemo(() => {
        if (!activeSubLayout) return [];
        const descendantHids = new Set<string>([activeSubLayout]);
        // Multi-pass to collect all descendants
        let changed = true;
        while (changed) {
            changed = false;
            for (const f of allResolved) {
                if (f.parentHid && descendantHids.has(f.parentHid)) {
                    const hid = f.configuration._hid.toString();
                    if (!descendantHids.has(hid)) {
                        descendantHids.add(hid);
                        changed = true;
                    }
                }
            }
        }
        return allResolved.filter(f => f.parentHid && descendantHids.has(f.parentHid));
    }, [allResolved, activeSubLayout]);

    // Also include designer elements that are children of this parent (new fields added during this session)
    const designerChildFields = useMemo(() => {
        if (!activeSubLayout) return [];
        return elements.filter(
            e => e.parent === activeSubLayout || e.parent === parentElement?.id,
        );
    }, [activeSubLayout, parentElement, elements]);

    // Merge entity subfields with designer children (dedup by name and HID)
    const merged = useMemo(() => {
        const entityNames = new Set(subFieldsResolved.map(f => f.id));
        const entityHids = new Set(subFieldsResolved.map(f => f.configuration._hid.toString()));
        const fromDesigner: ResolvedEntityField[] = designerChildFields
            .filter(e => !entityNames.has(e.configuration.name) && !entityHids.has(e.configuration._hid.toString()))
            .map(e => ({ id: e.configuration.name, configuration: e.configuration, parentHid: activeSubLayout }));
        return [...subFieldsResolved, ...fromDesigner];
    }, [subFieldsResolved, designerChildFields, activeSubLayout]);

    // Build grouped tree with depth (relative to activeSubLayout)
    const grouped = useMemo(() => {
        const directChildren = merged.filter(f => f.parentHid === activeSubLayout);
        const byParent = new Map<string, ResolvedEntityField[]>();
        for (const f of merged) {
            if (f.parentHid) {
                const list = byParent.get(f.parentHid) ?? [];
                list.push(f);
                byParent.set(f.parentHid, list);
            }
        }

        const result: Array<ResolvedEntityField & { depth: number }> = [];
        const addWithChildren = (field: ResolvedEntityField, depth: number) => {
            result.push({ ...field, depth });
            const children = byParent.get(field.configuration._hid.toString());
            if (children) {
                const sorted = [...children].sort((a, b) =>
                    (a.configuration.label ?? '').localeCompare(b.configuration.label ?? ''),
                );
                for (const child of sorted) {
                    addWithChildren(child, depth + 1);
                }
            }
        };

        const sortedDirect = [...directChildren].sort((a, b) =>
            (a.configuration.label ?? '').localeCompare(b.configuration.label ?? ''),
        );
        for (const field of sortedDirect) {
            addWithChildren(field, 0);
        }
        return result;
    }, [merged, activeSubLayout]);

    // Determine which assigned parents still have unassigned children
    const parentsWithUnassigned = useMemo(
        () => buildParentsWithUnassignedChildren(merged, assignedFieldIds),
        [merged, assignedFieldIds],
    );

    // Filter: show unassigned fields + assigned parents that have unassigned children (disabled)
    const visible = grouped
        .filter(f => {
            if (HIDDEN_FIELD_NAMES.includes(f.id)) return false;
            if (!matchesSearch(f.configuration.label, search)) return false;
            return true;
        })
        .map(f => {
            const isAssigned = assignedFieldIds.has(f.id);
            const hid = f.configuration._hid.toString();
            const hasUnassignedChildren = parentsWithUnassigned.has(hid);
            if (isAssigned && !hasUnassignedChildren) return null;
            return { ...f, disabled: isAssigned };
        })
        .filter((f): f is NonNullable<typeof f> => f !== null);

    return (
        <Box>
            <Typography variant="overline" sx={{ px: 0.5, display: 'block' }}>
                <T>Subfields</T>
            </Typography>
            {visible.length === 0 && (
                <Box sx={{ p: 1, color: 'text.secondary', fontSize: '0.8rem' }}>
                    <T>{search ? 'No matching subfields.' : 'All subfields are used in the layout.'}</T>
                </Box>
            )}
            {visible.map(field => (
                <FieldDraggable key={field.id} field={field} depth={field.depth} disabled={field.disabled} />
            ))}
        </Box>
    );
}

function EmbeddedList({ search, assignedIds }: { search: string; assignedIds: Set<string> }) {
    const { embedded } = useLayoutsStore();

    const visible = embedded
        .filter(e => matchesSearch(e.label, search))
        .sort((a, b) => (a.label ?? '').localeCompare(b.label ?? ''));

    if (visible.length === 0) return null;

    return (
        <>
            <Typography variant="overline" sx={{ px: 0.5, pt: 1.5, display: 'block' }}>
                <T>Embedded</T>
            </Typography>
            {visible.map(item => {
                const hid = getHid(item);
                return (
                    <EmbeddedDraggable
                        key={hid}
                        item={item}
                        disabled={assignedIds.has(hid)}
                    />
                );
            })}
        </>
    );
}

function EmbeddedDraggable({ item, disabled = false }: { item: ILayoutEmbeddedItem; disabled?: boolean }) {
    const hid = getHid(item);
    const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
        id: `embedded-${hid}`,
        data: { type: 'embedded', hid, label: item.label },
        disabled,
    });

    return (
        <Box
            ref={setNodeRef}
            {...(disabled ? {} : { ...listeners, ...attributes })}
            sx={{
                p: 1,
                mb: 0.5,
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 1,
                cursor: disabled ? 'default' : 'grab',
                opacity: disabled ? 0.5 : isDragging ? 0.3 : 1,
                bgcolor: 'background.paper',
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                ...(!disabled && { '&:hover': { borderColor: 'primary.light', bgcolor: 'action.hover' } }),
                transition: 'all 0.15s ease',
            }}
        >
            <WebIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
            <Box>
                <Typography variant="subtitle2" sx={{ fontSize: '0.8rem' }}>{item.label}</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    embedded
                    {disabled && <> &middot; <T>already placed</T></>}
                </Typography>
            </Box>
        </Box>
    );
}

function NewFieldsList({ search }: { search: string }) {
    const { fieldTypes } = useFormDesignerState();
    const filtered = fieldTypes
        .filter(ft => matchesSearch(ft.label, search))
        .sort((a, b) => (a.label ?? '').localeCompare(b.label ?? ''));
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            {filtered.map(ft => (
                <NewFieldDraggable key={ft.fieldType} fieldTypeInfo={ft} />
            ))}
        </Box>
    );
}

// ── Field Draggables ──────────────────────────────────────────────────

function FieldDraggable({ field, depth = 0, disabled = false }: {
    field: Omit<IFormDesignerFieldConfiguration, 'parent'>;
    depth?: number;
    disabled?: boolean;
}) {
    const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
        id: `existing-field-${field.id}`,
        data: { type: 'field', item: { ...field } },
        disabled,
    });

    return (
        <Box
            ref={setNodeRef}
            {...(disabled ? {} : { ...listeners, ...attributes })}
            sx={{
                p: 1,
                mb: 0.5,
                ml: depth * 1.5,
                border: '1px solid',
                borderColor: 'divider',
                borderLeft: depth > 0 ? '3px solid' : '1px solid',
                borderLeftColor: depth > 0 ? 'primary.light' : 'divider',
                borderRadius: 1,
                cursor: disabled ? 'default' : 'grab',
                opacity: disabled ? 0.5 : isDragging ? 0.3 : 1,
                bgcolor: 'background.paper',
                ...(!disabled && { '&:hover': { borderColor: 'primary.light', bgcolor: 'action.hover' } }),
                transition: 'all 0.15s ease',
            }}
        >
            <Typography variant="subtitle2" sx={{ fontSize: '0.8rem' }}>{field.configuration.label}</Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {field.configuration.fieldType}
                {disabled && <> &middot; <T>already placed in the form</T></>}
            </Typography>
        </Box>
    );
}

function NewFieldDraggable({ fieldTypeInfo }: { fieldTypeInfo: IFieldTypeInformation }) {
    const { formConfiguration, elements } = useFormDesignerState();

    const baseConfig = getFieldDataEmpty(fieldTypeInfo.fieldType as FieldTypes, formConfiguration.bundle);
    if (!baseConfig) return null;

    const baseName = baseConfig.name;
    const existingCount = elements.filter(e => e.configuration.name.startsWith(baseName)).length;
    const fieldNumber = existingCount + 1;
    const configuration: IField = {
        ...baseConfig,
        label: `${baseConfig.label} ${fieldNumber}`,
        name: `${baseName}${fieldNumber}`,
    };

    const item: Omit<IFormDesignerFieldConfiguration, 'parent'> = {
        id: configuration._hid.toString(),
        configuration,
        isNew: true,
    };

    const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
        id: `new-field-${fieldTypeInfo.fieldType}`,
        data: { type: 'field', item },
    });

    return (
        <Box
            ref={setNodeRef}
            {...listeners}
            {...attributes}
            sx={{
                p: 1,
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 1,
                cursor: 'grab',
                opacity: isDragging ? 0.3 : 1,
                bgcolor: 'background.paper',
                '&:hover': { borderColor: 'primary.light', bgcolor: 'action.hover' },
                transition: 'all 0.15s ease',
            }}
        >
            <Typography variant="subtitle2" sx={{ fontSize: '0.8rem' }}>{fieldTypeInfo.label}</Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>{fieldTypeInfo.description}</Typography>
        </Box>
    );
}
