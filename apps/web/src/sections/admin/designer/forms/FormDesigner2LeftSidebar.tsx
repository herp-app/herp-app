import type { IFormDesignerFieldConfiguration } from './FormDesigner2Context';
import type { FieldTypes } from '../../fields/fieldsEmptyData';
import type { IField, IFieldTypeInformation } from 'herp-types';
import { useState } from 'react';
import { Box, Divider, IconButton, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import { useDraggable } from '@dnd-kit/core';
import { getUntrackedObject } from 'react-tracked';
import UndoIcon from '@mui/icons-material/Undo';
import RedoIcon from '@mui/icons-material/Redo';
import TuneIcon from '@mui/icons-material/Tune';
import T from '../../../../components/translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import getFieldDataEmpty from '../../fields/fieldsEmptyData';
import { useFormDesigner2State, useFormDesigner2Dispatch } from './FormDesigner2Context';
import { PALETTE_ITEMS, PaletteItem } from '../layouts2/LayoutDesigner2Sidebar';
import { DeleteDropZone } from '../layouts2/LayoutDesigner2BottomBar';
import { SYSTEM_FIELD_NAMES } from './FormDesignerSidbarExistingField';

// ── Tabs ──────────────────────────────────────────────────────────────

enum SidebarTab {
    Fields = 0,
    Layout = 1,
}

export default function FormDesigner2LeftSidebar({ onOpenLayoutChooser }: { onOpenLayoutChooser?: () => void }) {
    const { canUndo, canRedo, advancedMode, templateLayoutHid } = useFormDesigner2State();
    const dispatch = useFormDesigner2Dispatch();
    const isTemplateMode = !!templateLayoutHid;
    const [activeTab, setActiveTab] = useState<SidebarTab>(SidebarTab.Fields);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'auto' }}>
            {/* Top bar: undo/redo + advanced toggle */}
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', p: 1, pb: 0 }}>
                <Typography variant="subtitle2"><T>Form Designer</T></Typography>
                <Box>
                    {!isTemplateMode && (
                        <Tooltip title="Advanced mode">
                            <IconButton
                                size="small"
                                onClick={() => dispatch({ type: 'TOGGLE_ADVANCED' })}
                                color={advancedMode ? 'primary' : 'default'}
                            >
                                <TuneIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    )}
                    <Tooltip title="Undo (Ctrl+Z)">
                        <span>
                            <IconButton size="small" disabled={!canUndo} onClick={() => dispatch({ type: 'UNDO' })}>
                                <UndoIcon fontSize="small" />
                            </IconButton>
                        </span>
                    </Tooltip>
                    <Tooltip title="Redo (Ctrl+Shift+Z)">
                        <span>
                            <IconButton size="small" disabled={!canRedo} onClick={() => dispatch({ type: 'REDO' })}>
                                <RedoIcon fontSize="small" />
                            </IconButton>
                        </span>
                    </Tooltip>
                </Box>
            </Box>

            <Tabs
                value={activeTab}
                onChange={(_, v) => setActiveTab(v)}
                variant="fullWidth"
                sx={{ minHeight: 36, '& .MuiTab-root': { minHeight: 36, py: 0.5 } }}
            >
                <Tab label={<T>Fields</T>} value={SidebarTab.Fields} />
                <Tab label={<T>Layout</T>} value={SidebarTab.Layout} />
            </Tabs>

            <Divider />

            <Box sx={{ flexGrow: 1, overflow: 'auto', p: 1 }}>
                {activeTab === SidebarTab.Fields && <FieldsPanel />}
                {activeTab === SidebarTab.Layout && <LayoutPanel onOpenLayoutChooser={onOpenLayoutChooser} />}
            </Box>

            <Box sx={{ p: 1, borderTop: 1, borderColor: 'divider' }}>
                <DeleteDropZone />
            </Box>
        </Box>
    );
}

// ── Fields Panel ──────────────────────────────────────────────────────

const HIDDEN_FIELD_NAMES = ['deleted'];

function FieldsPanel() {
    const { formConfiguration, elements, fieldTypes } = useFormDesigner2State();
    const [subTab, setSubTab] = useState<0 | 1>(0);

    return (
        <Box>
            <Tabs
                value={subTab}
                onChange={(_, v) => setSubTab(v)}
                variant="fullWidth"
                sx={{ minHeight: 32, mb: 1, '& .MuiTab-root': { minHeight: 32, py: 0.5, fontSize: '0.75rem' } }}
            >
                <Tab label={<T>Existing</T>} value={0} />
                <Tab label={<T>New</T>} value={1} />
            </Tabs>

            {subTab === 0 && <ExistingFieldsList />}
            {subTab === 1 && <NewFieldsList />}
        </Box>
    );
}

function ExistingFieldsList() {
    const { formConfiguration, elements, slotAssignments } = useFormDesigner2State();

    const assignedFieldIds = new Set(Object.values(slotAssignments).flat());

    // Entity fields
    const existingFields = Object.entries(formConfiguration.entity?.fields ?? {}).map(([_key, field]) => {
        const untracked = getUntrackedObject(field);
        return {
            id: field.name,
            configuration: untracked ? untracked : field,
        };
    });

    const availableEntityFields = existingFields
        .filter(f => !HIDDEN_FIELD_NAMES.includes(f.id))
        .filter(f => !assignedFieldIds.has(f.id));

    // Bundle fields
    const bundleFilter = JSON.stringify({ fields: { bundle: { $eq: formConfiguration.bundle } } });
    const { data: bundleFieldsResponse } = useConfiguration<{ data: Array<IField>; length: number }>(
        `/fields?filter=${encodeURIComponent(bundleFilter)}`
    );

    const entityFieldNames = new Set(Object.keys(formConfiguration.entity?.fields ?? {}));
    const bundleFields = (bundleFieldsResponse?.data ?? [])
        .filter(f => !entityFieldNames.has(f.name))
        .filter(f => !HIDDEN_FIELD_NAMES.includes(f.name))
        .filter(f => !SYSTEM_FIELD_NAMES.includes(f.name))
        .filter(f => !assignedFieldIds.has(f.name));

    return (
        <Box>
            <Typography variant="overline" sx={{ px: 0.5, display: 'block' }}>
                <T>Entity Fields</T>
            </Typography>
            {availableEntityFields.length === 0 && (
                <Box sx={{ p: 1, color: 'text.secondary', fontSize: '0.8rem' }}>
                    <T>All fields are used in the form.</T>
                </Box>
            )}
            {availableEntityFields.map(field => (
                <FieldDraggable key={field.id} field={field} />
            ))}

            <Typography variant="overline" sx={{ px: 0.5, pt: 1.5, display: 'block' }}>
                <T>Fields in Bundle</T>
            </Typography>
            {bundleFields.length === 0 && (
                <Box sx={{ p: 1, color: 'text.secondary', fontSize: '0.8rem' }}>
                    <T>No additional fields available.</T>
                </Box>
            )}
            {bundleFields.map(field => (
                <FieldDraggable
                    key={field._hid.toString()}
                    field={{ id: field.name, configuration: field, isReused: true }}
                />
            ))}
        </Box>
    );
}

function NewFieldsList() {
    const { fieldTypes } = useFormDesigner2State();

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            {fieldTypes.map(ft => (
                <NewFieldDraggable key={ft.fieldType} fieldTypeInfo={ft} />
            ))}
        </Box>
    );
}

// ── Field Draggables ──────────────────────────────────────────────────

function FieldDraggable({ field }: {
    field: Omit<IFormDesignerFieldConfiguration, 'parent'>;
}) {
    const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
        id: `existing-field-${field.id}`,
        data: { type: 'field', item: { ...field } },
    });

    return (
        <Box
            ref={setNodeRef}
            {...listeners}
            {...attributes}
            sx={{
                p: 1,
                mb: 0.5,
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
            <Typography variant="subtitle2" sx={{ fontSize: '0.8rem' }}>{field.configuration.label}</Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>{field.configuration.fieldType}</Typography>
        </Box>
    );
}

function NewFieldDraggable({ fieldTypeInfo }: { fieldTypeInfo: IFieldTypeInformation }) {
    const { formConfiguration, elements } = useFormDesigner2State();

    const baseConfig = getFieldDataEmpty(fieldTypeInfo.fieldType as FieldTypes, formConfiguration.bundle);
    if (!baseConfig) return null;

    const existingCount = elements.filter(e => e.configuration.name.startsWith('newField')).length;
    const fieldNumber = existingCount + 1;
    const configuration: IField = {
        ...baseConfig,
        label: `${baseConfig.label} ${fieldNumber}`,
        name: `newField${fieldNumber}`,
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

// ── Layout Panel ──────────────────────────────────────────────────────

function LayoutPanel({ onOpenLayoutChooser }: { onOpenLayoutChooser?: () => void }) {
    const { templateLayoutHid } = useFormDesigner2State();
    const isTemplateMode = !!templateLayoutHid;

    if (isTemplateMode) {
        return (
            <Box sx={{ p: 1 }}>
                <Typography variant="body2" sx={{ color: 'text.secondary', fontSize: '0.8rem' }}>
                    <T>You are using a layout template. To create a custom layout change Layout Type</T>{' '}
                    <Box
                        component="span"
                        onClick={onOpenLayoutChooser}
                        sx={{ color: 'error.main', cursor: 'pointer', textDecoration: 'underline' }}
                    >
                        <T>here</T>
                    </Box>
                </Typography>
            </Box>
        );
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase' }}>
                <T>Drag to add</T>
            </Typography>
            {PALETTE_ITEMS.map((item) => (
                <PaletteItem key={item.regionLayout ? `${item.type}-${item.regionLayout}` : item.type} item={item} />
            ))}
        </Box>
    );
}
