import type { IField, ISchema } from 'herp-types';
import { useCallback } from 'react';
import { useChange } from '../save/DesignerSave';
import { useFieldUpdater } from '../field/useFieldUpdater';
import FieldStructureEditor from './FieldStructureEditor';
import { Modal } from '../../../../../app/modal/Modal';
import styles from './FieldStructureModal.module.css';

/**
 * @file Modal that edits the sub-fields of a document or block field.
 *
 * The modal is **chrome only**. There is one DesignerSave for the whole
 * designer (FormDesigner / DisplayDesigner) — every edit inside the modal
 * pushes directly into that outer scope and is reflected in the global
 * DesignerStore. Closing the modal therefore does nothing destructive:
 * the edits are already in the store and can be undone through the
 * top-level history. No Apply/Cancel split, no mergeChanges, no dirty
 * tracking. Its boxes are a CSS module (herp-ui, handover 10.10).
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
    // The global modal path bar shows the breadcrumb. Each nested structure
    // modal is its own crumb, so we only carry this level's label (the
    // innermost breadcrumb segment = this field).
    const label = breadcrumb[breadcrumb.length - 1] ?? String(parentField.label ?? '');
    return (
        // 90vw × 80vh — big enough for 3-pane editing without going fullscreen
        // so the underlying designer stays in peripheral view.
        <Modal
            open={open}
            label={label}
            size={{ width: '90vw', height: '80vh' }}
            onApply={onClose}
            onClose={onClose}
        >
            <div className={styles.modalBody}>
                <ModalBody parentField={parentField} />
            </div>
        </Modal>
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
    const pushFieldUpdate = useFieldUpdater();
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
        pushFieldUpdate(liveParent, { fields: next } as Partial<IField>);
    }, [pushFieldUpdate, liveParent]);

    return (
        <div className={styles.editor}>
            <FieldStructureEditor
                parentHid={parentHid}
                bundle={parentField.bundle}
                fields={fields}
                onFieldsChange={handleFieldsChange}
            />
        </div>
    );
}
