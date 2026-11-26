import * as React from "react";
import { cx } from "../../utils/cx";
import styles from "./FieldRow.module.css";

/**
 * @file herp-ui FieldRow: one field on a detail or edit page as a label | value row (Improvement 13),
 * with the props the handover proposes: `label`, `required`, `htmlFor`, the value or input as
 * children, plus `labelPlacement` (the yml's `left` / `top`). A left row is a 32px grid of label 2/5
 * and value 3/5; below 320px of its own width the label moves on top, as the app's FieldLabelRow does
 * today. The row draws no divider: the FieldRowList that stacks rows draws the lines between them
 * (handover 10.1); the row marks itself (`data-field-row="read" | "edit"`) for it. In edit mode
 * (`htmlFor` set) the label is a real `<label for>` of the input, and label and input align at the
 * top, the label on the input's first text line, so a multi-line input keeps its label beside its
 * first line. `labelEnd` holds small content at the end of the label's first line (presence avatars).
 */

export interface FieldRowProps extends React.HTMLAttributes<HTMLDivElement> {
    /** The field label, already translated. */
    label: React.ReactNode;
    /** Shows the required mark after the label. */
    required?: boolean;
    /** Id of the input the label names (edit mode: top-aligned row); without it the label is plain text. */
    htmlFor?: string;
    /** `left` (default) or `top`. */
    labelPlacement?: "left" | "top";
    /** Small content at the end of the label's first line, e.g. presence avatars (20px high). */
    labelEnd?: React.ReactNode;
    /** The value (read mode) or the input (edit mode). */
    children?: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const FieldRow = React.forwardRef<HTMLDivElement, FieldRowProps>(function FieldRow(props, ref) {
    const { label, required = false, htmlFor, labelPlacement = "left", labelEnd, className, children, ...divProps } = props;
    const mode = htmlFor !== undefined ? "edit" : "read";
    const labelContent = (
        <>
            {/* First in the markup: it floats to the cell's end, on the label's first line. */}
            {labelEnd !== undefined && labelEnd !== null && labelEnd !== false && (
                <span className={styles.labelEnd} data-label-end="">{labelEnd}</span>
            )}
            {label}
            {required && <span className={styles.required} aria-hidden="true">{" *"}</span>}
        </>
    );

    return (
        <div {...divProps} ref={ref} className={cx(styles.root, className)} data-placement={labelPlacement} data-mode={mode} data-field-row={mode}>
            <div className={styles.row}>
                {htmlFor !== undefined
                    ? <label className={styles.label} htmlFor={htmlFor}>{labelContent}</label>
                    : <span className={styles.label}>{labelContent}</span>}
                <div className={styles.value}>{children}</div>
            </div>
        </div>
    );
});

FieldRow.displayName = "FieldRow";
