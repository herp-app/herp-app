import type { IField, IFieldTypeInformation, LayoutSlotElementVariantKey } from 'herp-types';
import { Box, Typography } from '@mui/material';
import WebIcon from '@mui/icons-material/Web';
import TextFieldsIcon from '@mui/icons-material/TextFields';
import VisibilityIcon from '@mui/icons-material/Visibility';
import TableChartIcon from '@mui/icons-material/TableChart';
import { useDraggable } from '@dnd-kit/core';
import type { EmbeddedLayout } from '../layout/placedField';

/** Existing entity-field card. Drag data: `{ type:'element', fieldHid,
 *  fieldName, label }`. Default placement path in `FormDesigner.handlePaletteDrop`
 *  consumes it. `fieldName` is needed to key the field into `entity.fields`
 *  when the drop targets a form whose entity doesn't yet reference it. */
export function FieldDraggable({ field, disabled = false }: {
    field: IField;
    disabled?: boolean;
}) {
    const fHid = String(field._hid);
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `existing-field-${fHid}`,
        data: { type: 'element', fieldHid: fHid, fieldName: field.name, label: field.label },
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
                ...(!disabled && { '&:hover': { borderColor: 'primary.light', bgcolor: 'action.hover' } }),
                transition: 'all 0.15s ease',
            }}
        >
            <Typography variant="subtitle2" sx={{ fontSize: '0.8rem' }}>{field.label ?? fHid}</Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {field.fieldType}
                {disabled && <> &middot; already placed in the form</>}
            </Typography>
        </Box>
    );
}

/** "New" tab card for creating fresh fields. Drag data carries `isNew:true`
 *  so the drop handler knows to create the field + entity link instead of
 *  placing an existing one. */
export function NewFieldDraggable({ fieldTypeInfo }: { fieldTypeInfo: IFieldTypeInformation }) {
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `new-field-${fieldTypeInfo.fieldType}`,
        data: {
            type: 'element',
            isNew: true,
            fieldType: fieldTypeInfo.fieldType,
            label: fieldTypeInfo.label,
        },
    });
    return (
        <Box
            ref={setNodeRef}
            {...attributes}
            {...listeners}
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
            <Typography variant="subtitle2" sx={{ fontSize: '0.8rem' }}>{fieldTypeInfo.label}</Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {fieldTypeInfo.description ?? fieldTypeInfo.fieldType}
            </Typography>
        </Box>
    );
}

/** Embedded-layout palette card. Drag data carries `isEmbedded:true` and the
 *  layout's real hid (no temp creation needed — embedded layouts are existing
 *  resources). */
export function EmbeddedDraggable({ item }: { item: EmbeddedLayout }) {
    const eHid = String(item._hid);
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `embedded-${eHid}`,
        data: { type: 'element', isEmbedded: true, embeddedHid: eHid, label: item.label },
    });
    return (
        <Box
            ref={setNodeRef}
            {...attributes}
            {...listeners}
            sx={{
                p: 1,
                mb: 0.5,
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 1,
                cursor: 'grab',
                opacity: isDragging ? 0.3 : 1,
                bgcolor: 'background.paper',
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                '&:hover': { borderColor: 'primary.light', bgcolor: 'action.hover' },
                transition: 'all 0.15s ease',
            }}
        >
            <WebIcon sx={{ fontSize: 16, color: 'info.main' }} />
            <Box>
                <Typography variant="subtitle2" sx={{ fontSize: '0.8rem' }}>{item.label}</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>embedded</Typography>
            </Box>
        </Box>
    );
}

/** Drag-card for a standalone layout element variant (text / display / view).
 *  Drag data carries `kind: 'text' | 'display' | 'view'`; the drop handler
 *  routes to a branch that creates a placement with an empty initial element
 *  block of that variant. See notes/STANDALONE_LAYOUT_ELEMENTS.md. */
const LAYOUT_ELEMENT_META: Record<'text' | 'display' | 'view', { label: string; description: string; Icon: typeof WebIcon }> = {
    text: { label: 'Text', description: 'Inline markdown block', Icon: TextFieldsIcon },
    display: { label: 'Display', description: 'Embedded display of a content record', Icon: VisibilityIcon },
    view: { label: 'View', description: 'Embedded list / table / kanban', Icon: TableChartIcon },
};

export function LayoutElementDraggable({ kind }: { kind: 'text' | 'display' | 'view' }) {
    const meta = LAYOUT_ELEMENT_META[kind];
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `layout-element-${kind}`,
        // Mark the payload kind so `handlePaletteDrop` can dispatch:
        // - `type: 'element'` keeps the existing palette-element drop path.
        // - `layoutElementKind` is the new branch discriminator.
        data: { type: 'element', layoutElementKind: kind satisfies LayoutSlotElementVariantKey },
    });
    const { Icon, label, description } = meta;
    return (
        <Box
            ref={setNodeRef}
            {...attributes}
            {...listeners}
            sx={{
                p: 1,
                mb: 0.5,
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 1,
                cursor: 'grab',
                opacity: isDragging ? 0.3 : 1,
                bgcolor: 'background.paper',
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                '&:hover': { borderColor: 'primary.light', bgcolor: 'action.hover' },
                transition: 'all 0.15s ease',
            }}
        >
            <Icon sx={{ fontSize: 16, color: 'text.secondary' }} />
            <Box>
                <Typography variant="subtitle2" sx={{ fontSize: '0.8rem' }}>{label}</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>{description}</Typography>
            </Box>
        </Box>
    );
}
