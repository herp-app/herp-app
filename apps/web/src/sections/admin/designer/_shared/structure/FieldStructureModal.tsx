import type { IField, ISchema, IValues } from 'herp-types';
import {
    Box, Breadcrumbs, Button, Dialog, DialogActions, DialogContent, DialogTitle,
    IconButton, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useCallback, useRef, useState } from 'react';
import T from '../../../../../components/translation/Translation';
import { DesignerSave, useChange, useDesignerSave, type DesignerSaveRef } from '../save/DesignerSave';
import { HistoryProvider } from '../history/HistoryProvider';
import { SelectionProvider } from '../SelectionContext';
import FieldStructureEditor from './FieldStructureEditor';
import { EmbeddedSubFieldsSync } from './EmbeddedSubFieldsSync';

/**
 * Modal-scoped sub-designer for the `fields` schema of a parent FieldDocument /
 * FieldBlock. Per DESIGNER_STRUCTURE.md it mounts its **own**
 * `<DesignerSave>` + `<HistoryProvider>`; on Confirm the modal's pending
 * changes are merged verbatim into the parent designer via
 * `parent.mergeChanges(child.getChanges())` (temp hids preserved). Cancel
 * drops the modal-scoped changes.
 *
 * The parent passes the live parent field — the modal opens a fresh local
 * change-set, seeds the editor with the parent's current `fields`, then
 * pushes a `field:update` for the parent inside the modal as the user
 * mutates the schema. The actual parent update is what flows up on Confirm.
 *
 * UI:
 *   - Big dialog (90vw × 80vh)
 *   - Header breadcrumb shows nesting depth, e.g. "Form › address › phones"
 *   - Confirm dialog on Cancel when the modal scope is dirty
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
    // Pull in the surrounding (parent) DesignerSave so we can flush our
    // child changes into it on Confirm. Captured in a ref so a remount of
    // children inside the modal doesn't re-bind the closure.
    const parentSave = useDesignerSave();
    const childRef = useRef<DesignerSaveRef>(null);
    const [discardOpen, setDiscardOpen] = useState(false);
    const [dirty, setDirty] = useState(false);

    const handleConfirm = useCallback(() => {
        const ref = childRef.current;
        if (ref) {
            const changes = ref.getChanges();
            if (changes.length > 0) parentSave.mergeChanges(changes);
        }
        onClose();
    }, [parentSave, onClose]);

    const handleCancel = useCallback(() => {
        if (dirty) setDiscardOpen(true);
        else onClose();
    }, [dirty, onClose]);

    return (
        <Dialog
            open={open}
            onClose={handleCancel}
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
                <IconButton size="small" onClick={handleCancel}>
                    <CloseIcon />
                </IconButton>
            </DialogTitle>

            <DialogContent sx={{ p: 0, overflow: 'hidden', display: 'flex' }}>
                <DesignerSave
                    saveRef={childRef}
                    onChange={(c) => setDirty(c.length > 0)}
                >
                    <HistoryProvider>
                        <SelectionProvider>
                            <ModalBody parentField={parentField} breadcrumb={breadcrumb} />
                        </SelectionProvider>
                    </HistoryProvider>
                </DesignerSave>
            </DialogContent>

            <DialogActions sx={{ borderTop: 1, borderColor: 'divider' }}>
                <Button onClick={handleCancel}><T>Cancel</T></Button>
                <Button variant="contained" onClick={handleConfirm}><T>Apply</T></Button>
            </DialogActions>

            <Dialog open={discardOpen} onClose={() => setDiscardOpen(false)} maxWidth="xs">
                <DialogTitle><T>Discard changes?</T></DialogTitle>
                <DialogContent>
                    <Typography variant="body2">
                        <T>Pending changes inside this editor will be lost.</T>
                    </Typography>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setDiscardOpen(false)}><T>Keep editing</T></Button>
                    <Button color="error" variant="contained" onClick={() => { setDiscardOpen(false); onClose(); }}>
                        <T>Discard</T>
                    </Button>
                </DialogActions>
            </Dialog>
        </Dialog>
    );
}

// ── Modal body ────────────────────────────────────────────────────────

/**
 * Renders the structure editor inside the modal-scoped DesignerSave. Pushes
 * a `field:update` for the parent every time the schema changes so the
 * fields-map travels up to the parent designer on Confirm via mergeChanges.
 */
function ModalBody({
    parentField, breadcrumb: _breadcrumb,
}: {
    parentField: IField & { fields?: ISchema };
    breadcrumb: string[];
}) {
    const { pushChange } = useDesignerSave();
    const parentHid = String(parentField._hid);
    // Live-merge the parent against the modal-scoped change-set: subsequent
    // schema mutations update the same `field:update` op rather than stacking.
    const parentChange = useChange('field', parentHid);
    const liveParent = (parentChange?.kind === 'update'
        ? { ...parentField, ...(parentChange.data as Partial<IField>) }
        : parentField) as IField & { fields?: ISchema };
    const fields = (liveParent.fields ?? {}) as ISchema;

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
            <EmbeddedSubFieldsSync parentField={liveParent} parentHid={parentHid} />
            <FieldStructureEditor
                parentHid={parentHid}
                bundle={parentField.bundle}
                fields={fields}
                onFieldsChange={handleFieldsChange}
            />
        </Box>
    );
}
