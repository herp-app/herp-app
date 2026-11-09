import type { ReactNode } from 'react';
import styles from './FactEditCell.module.css';

/**
 * @file The key-facts cell of a form input (`fieldDesign: fact`, edit mode): the same cell as the
 * read cell of FieldDisplayLabel (padding, `data-fact-cell`, so a `strip` wrapper draws the dividers
 * between cells) with the field's label as a small `<label for>` on top. Without a label the input
 * keeps its own (widgets that cannot hide it).
 */

interface FactEditCellProps {
    /** The (already translated) label; leave it out when the widget shows its own. */
    label?: ReactNode;
    /** Marks the label of a required input. */
    required?: boolean;
    /** Id of the input the label belongs to. */
    htmlFor: string;
    children: ReactNode;
}

export function FactEditCell({ label, required = false, htmlFor, children }: FactEditCellProps) {
    return (
        <div className={styles.cell} data-fact-cell="">
            {label !== undefined && (
                <label className={styles.label} htmlFor={htmlFor}>
                    {label}
                    {required && <span aria-hidden="true">{' *'}</span>}
                </label>
            )}
            <div className={styles.value}>{children}</div>
        </div>
    );
}

export default FactEditCell;
