import * as React from "react";
import { cx } from "../../utils/cx";
import styles from "./FieldRowList.module.css";

/**
 * @file herp-ui FieldRowList: the container that stacks the field rows of a detail page and draws the
 * hairline between them (handover 10.1): a line above every item that holds a FieldRow in read mode
 * and follows another such item, so there is never a line above the first row (e.g. under a
 * SectionCard header) and none in edit mode (inputs frame themselves). Items without a row (a
 * timeline, a text) get no line. The line belongs to the list, not to the row; a FieldRow alone has
 * none. The items may be the rows themselves or elements wrapping one.
 */

export interface FieldRowListProps extends React.HTMLAttributes<HTMLDivElement> {
    /** The rows, or elements that each wrap one row. */
    children?: React.ReactNode;
    /** Class on the root (layout only, e.g. a grid or a gap; the root has no outer margin). */
    className?: string;
}

export const FieldRowList = React.forwardRef<HTMLDivElement, FieldRowListProps>(function FieldRowList(props, ref) {
    const { className, children, ...divProps } = props;
    return (
        <div {...divProps} ref={ref} className={cx(styles.root, className)}>
            {children}
        </div>
    );
});

FieldRowList.displayName = "FieldRowList";
