import type { ReactNode } from 'react';
import { FieldRow } from 'herp-ui';

/**
 * @file The label row of a field whose label sits on the left (`labelPlacement: left`), drawn by the
 * herp-ui FieldRow: a label column (2/5) beside the value column (3/5) and below 320px of its own
 * width the label on top. The row draws no line: the slot that stacks the fields (a herp-ui
 * FieldRowList) draws the lines between rows (handover 10.1).
 * Shared by display fields (`FieldDisplayLabel`, mode `read`) and form inputs (`Field`, mode `edit`,
 * where the label is a `<label htmlFor>` of the input, the row aligns at the top and the widget
 * drops its own label). `data-field-label-row` marks the row for specs and the designer preview.
 * `labelPlacement: top` keeps a widget whose label must sit on top (attribute lists) in the same row
 * rhythm as its left-labelled neighbours: the line from the list and the row spacing, the label above
 * the value.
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
    /** `left` (default) or `top` (label above the value, still a row with its divider). */
    labelPlacement?: 'left' | 'top';
    /** Small content at the end of the label's first line (the form's presence avatars). */
    labelEnd?: ReactNode;
    children: ReactNode;
}

export function FieldLabelRow({ label, required = false, htmlFor, mode = 'read', labelPlacement = 'left', labelEnd, children }: FieldLabelRowProps) {
    return (
        <FieldRow
            label={label}
            required={required}
            labelPlacement={labelPlacement}
            labelEnd={labelEnd}
            // FieldRow is in edit mode (a real label, top-aligned) exactly when it names an input.
            htmlFor={mode === 'edit' ? (htmlFor ?? '') : undefined}
            data-field-label-row=""
        >
            {children}
        </FieldRow>
    );
}

export default FieldLabelRow;
