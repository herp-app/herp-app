import type { ReactNode } from 'react';
import styles from './FieldLabelRow.module.css';

/**
 * @file The label row of a field whose label sits on the left (`labelPlacement: left`): a label
 * column (2fr) beside the value column (3fr), a divider below and a min-height of a small control.
 * Below 320px of its own width it collapses to label-on-top (container query). Shared by display
 * fields (`FieldDisplayLabel`, mode `read`) and form inputs (`Field`, mode `edit`, where the label
 * is a `<label htmlFor>` of the input and the widget drops its own label).
 */

interface FieldLabelRowProps {
    /** The (already translated) label. */
    label: ReactNode;
    /** Marks the label of a required input. */
    required?: boolean;
    /** Id of the input the label belongs to (edit mode). */
    htmlFor?: string;
    /** `read`: a plain label element, value centred; `edit`: a `<label>`, both cells top-aligned. */
    mode?: 'read' | 'edit';
    children: ReactNode;
}

export function FieldLabelRow({ label, required = false, htmlFor, mode = 'read', children }: FieldLabelRowProps) {
    const requiredMark = required ? <span className={styles.requiredMark} aria-hidden="true">{' *'}</span> : null;
    return (
        <div className={styles.root} data-field-label-row="">
            <div className={styles.grid} data-mode={mode}>
                {mode === 'edit'
                    ? <label className={styles.label} htmlFor={htmlFor}>{label}{requiredMark}</label>
                    : <div className={styles.label}>{label}{requiredMark}</div>}
                <div className={styles.value}>{children}</div>
            </div>
        </div>
    );
}

export default FieldLabelRow;
