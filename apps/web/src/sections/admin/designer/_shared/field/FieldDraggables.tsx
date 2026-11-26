import type { IField, IFieldTypeInformation, LayoutSlotElementVariantKey } from 'herp-types';
import type { SvgIconComponent } from '@mui/icons-material';
import WebIcon from '@mui/icons-material/Web';
import { useDraggable } from '@dnd-kit/core';
import type { EmbeddedLayout } from '../layout/placedField';
import { PaletteCard } from './PaletteCard';

/**
 * @file Drag cards for the designer palettes: entity fields, field types,
 * embedded layouts and standalone layout elements, all drawn by the shared `PaletteCard` (compact in a
 * narrow palette).
 */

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
        <PaletteCard
            dragRef={setNodeRef}
            listeners={listeners}
            attributes={attributes}
            label={field.label ?? fHid}
            description={<>{field.fieldType}{disabled && <> &middot; already placed in the form</>}</>}
            disabled={disabled}
            dragging={isDragging}
        />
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
        <PaletteCard
            dragRef={setNodeRef}
            listeners={listeners}
            attributes={attributes}
            label={fieldTypeInfo.label}
            description={fieldTypeInfo.description ?? fieldTypeInfo.fieldType}
            dragging={isDragging}
        />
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
        <PaletteCard
            dragRef={setNodeRef}
            listeners={listeners}
            attributes={attributes}
            icon={<WebIcon sx={{ fontSize: 16, color: 'info.main' }} />}
            label={item.label}
            description="embedded"
            dragging={isDragging}
        />
    );
}

/** Drag-card for a standalone layout element variant (text / display / view /
 *  timeline). Presentational: label/description/Icon come from the central
 *  registry (see standaloneElements.tsx). Drag data carries `layoutElementKind`;
 *  the designer drop handlers create a placement with an empty element block of
 *  that variant. */
export function LayoutElementDraggable({ kind, label, description, Icon }: {
    kind: LayoutSlotElementVariantKey;
    label: string;
    description: string;
    Icon: SvgIconComponent;
}) {
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `layout-element-${kind}`,
        // Mark the payload kind so `handlePaletteDrop` can dispatch:
        // - `type: 'element'` keeps the existing palette-element drop path.
        // - `layoutElementKind` picks the layout-element branch.
        data: { type: 'element', layoutElementKind: kind },
    });
    return (
        <PaletteCard
            dragRef={setNodeRef}
            listeners={listeners}
            attributes={attributes}
            icon={<Icon sx={{ fontSize: 16 }} />}
            label={label}
            description={description}
            dragging={isDragging}
        />
    );
}
