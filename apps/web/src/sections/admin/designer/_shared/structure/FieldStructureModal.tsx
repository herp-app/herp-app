import type { IField, ISchema, IValues } from 'herp-types';
import {
    Box, Breadcrumbs, Button, Dialog, DialogActions, DialogContent, DialogTitle,
    IconButton, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useCallback } from 'react';
import T from '../../../../../components/translation/Translation';
import { useChange, useDesignerSave } from '../save/DesignerSave';
import FieldStructureEditor from './FieldStructureEditor';

/**
 * P4: modal is **chrome only**. There is one DesignerSave for the whole
 * designer (FormDesigner / DisplayDesigner) — every edit inside the modal
 * pushes directly into that outer scope and is reflected in the global
 * DesignerStore. Closing the modal therefore does nothing destructive:
 * the edits are already in the store and can be undone through the
 * top-level history. No Apply/Cancel split, no mergeChanges, no dirty
 * tracking.
 */

export interface FieldStructureModalProps {
    open: boolean;
    onClose: () => void;
    parentField: IField & { fields?: ISchema };
    /** Path segments shown in the breadcrumb. Innermost segment is the
     *  parent field's label (set by the caller). Outer modals/parents extend
     *  the array as the user descends into nested document fields. */
    breadcrumb: string[];
}

export default function FieldStructureModal({
    open, onClose, parentField, breadcrumb,
}: FieldStructureModalProps) {
    return (
        <Dialog
            open={open}
            onClose={onClose}
            // 90vw × 80vh — big enough for 3-pane editing without going
            // fullscreen so the underlying designer stays in peripheral view.
            maxWidth={false}
            PaperProps={{ sx: { width: '90vw', height: '80vh', maxHeight: '80vh' } }}
        >
            <DialogTitle
                sx={{
                    display: 'flex', alignItems: 'center', gap: 2,
                    borderBottom: 1, borderColor: 'divider',
                }}
            >
                <Breadcrumbs separator="›" sx={{ flexGrow: 1, '& .MuiBreadcrumbs-ol': { flexWrap: 'nowrap' } }}>
                    {breadcrumb.map((seg, i) => (
                        <Typography
                            key={`${i}-${seg}`}
                            variant="body2"
                            color={i === breadcrumb.length - 1 ? 'text.primary' : 'text.secondary'}
                            sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 280 }}
                        >
                            {seg}
                        </Typography>
                    ))}
                </Breadcrumbs>
                <IconButton size="small" onClick={onClose}>
                    <CloseIcon />
                </IconButton>
            </DialogTitle>

            <DialogContent sx={{ p: 0, overflow: 'hidden', display: 'flex' }}>
                <ModalBody parentField={parentField} />
            </DialogContent>

            <DialogActions sx={{ borderTop: 1, borderColor: 'divider' }}>
                <Button variant="contained" onClick={onClose}><T>Done</T></Button>
            </DialogActions>
        </Dialog>
    );
}

// ── Modal body ────────────────────────────────────────────────────────

/**
 * Renders the structure editor and pushes a `field:update` for the parent
 * directly into the outer designer scope on every schema mutation. The
 * DesignerStore re-keys/normalises sub-fields as the op flows through.
 */
function ModalBody({
    parentField,
}: {
    parentField: IField & { fields?: ISchema };
}) {
    const { pushChange } = useDesignerSave();
    const parentHid = String(parentField._hid);
    // `parentField` was resolved by the surrounding FieldEdit via
    // `useResolvedField`, which now prefers the DesignerStore over the
    // change-set's per-op data. The store rotates `parent.fields[oldName]
    // → parent.fields[newName]` on sub-field rename, but the change-set
    // entry still carries the un-rotated map — so we must NOT spread
    // `parentChange.data` over `parentField` (it would clobber the rotated
    // keys with stale ones, and the left-pane key flag would freeze on
    // the original name).
    //
    // We still read `parentChange` for the live label/description/etc. of
    // the parent itself, but pick `fields` exclusively from the resolved
    // parent — which is the store's rotated view.
    const parentChange = useChange('field', parentHid);
    const liveParent = (parentChange?.kind === 'update'
        ? {
            ...parentField,
            ...(parentChange.data as Partial<IField>),
            // Override: always take the rotated `.fields` from the resolved
            // parent (i.e. the store-hydrated view).
            fields: parentField.fields,
        }
        : parentField) as IField & { fields?: ISchema };
    const fields = (parentField.fields ?? {}) as ISchema;

    const handleFieldsChange = useCallback((next: ISchema) => {
        pushChange({
            type: 'field',
            op: {
                kind: 'update',
                hid: parentHid,
                data: {
                    ...liveParent,
                    fields: next,
                    _hid: parentField._hid,
                    type: 'field',
                    fieldType: parentField.fieldType,
                    bundle: parentField.bundle,
                } as unknown as IValues,
            },
        });
    }, [pushChange, parentHid, liveParent, parentField]);

    return (
        <Box sx={{ display: 'flex', width: '100%', height: '100%' }}>
            <FieldStructureEditor
                parentHid={parentHid}
                bundle={parentField.bundle}
                fields={fields}
                onFieldsChange={handleFieldsChange}
            />
        </Box>
    );
}
