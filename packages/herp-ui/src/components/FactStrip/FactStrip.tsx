import * as React from "react";
import { cx } from "../../utils/cx";
import { Icon } from "../Icon/Icon";
import styles from "./FactStrip.module.css";

/**
 * @file herp-ui FactStrip and FactCell: the key-facts strip under a detail page header (Improvement
 * 13), with the props the handover proposes (`FactCell`: `label`, `value`, `locked`, `changed`). The
 * strip is a description list on the paper surface that fits as many cells per row as there is room
 * for (each at least 120px), with hairlines between them. A cell shows its label above the value in
 * bodyStrong, a lock after the label when `locked`, a warning marker when `changed`. In edit mode the
 * value is the input itself.
 */

export interface FactStripProps extends React.HTMLAttributes<HTMLDListElement> {
    /** FactCells. */
    children: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const FactStrip = React.forwardRef<HTMLDListElement, FactStripProps>(function FactStrip(props, ref) {
    const { className, children, ...listProps } = props;
    return <dl {...listProps} ref={ref} className={cx(styles.strip, className)}>{children}</dl>;
});

FactStrip.displayName = "FactStrip";

export interface FactCellProps extends React.HTMLAttributes<HTMLDivElement> {
    /** The fact's label, already translated. */
    label: React.ReactNode;
    /** The value (read mode) or the input (edit mode); an empty value shows an en dash. */
    value?: React.ReactNode;
    /** Read-only presentation with a lock after the label. */
    locked?: boolean;
    /** Accessible name of the lock, already translated (e.g. "Locked"). */
    lockedLabel?: string;
    /** The value has an unsaved change: a warning marker. */
    changed?: boolean;
    /** Class on the root element. */
    className?: string;
}

export const FactCell = React.forwardRef<HTMLDivElement, FactCellProps>(function FactCell(props, ref) {
    const { label, value, locked = false, lockedLabel, changed = false, className, ...cellProps } = props;
    const empty = value === undefined || value === null || value === "";

    return (
        <div {...cellProps} ref={ref} className={cx(styles.cell, className)} data-changed={changed ? "" : undefined} data-locked={locked ? "" : undefined}>
            <dt className={styles.label}>
                {label}
                {locked && <Icon name="lock" size="sm" label={lockedLabel} className={styles.lock} />}
            </dt>
            <dd className={styles.value}>{empty ? "–" : value}</dd>
        </div>
    );
});

FactCell.displayName = "FactCell";
