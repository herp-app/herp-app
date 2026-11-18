import * as React from "react";
import { Separator } from "@base-ui/react/separator";
import { cx } from "../../utils/cx";
import styles from "./Divider.module.css";

/**
 * @file herp-ui Divider: a 1px hairline in the divider colour, on Base UI Separator, the counterpart
 * of MUI's Divider with `orientation` and `flexItem`. Horizontal by default; vertical for rows of
 * buttons, where `flexItem` lets it stretch to the row's height. No outer margin: the parent Stack's
 * spacing places it.
 */

export interface DividerProps extends React.HTMLAttributes<HTMLDivElement> {
    /** `horizontal` (default) or `vertical`. */
    orientation?: "horizontal" | "vertical";
    /** In a flex row: stretch to the row's height. */
    flexItem?: boolean;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const Divider = React.forwardRef<HTMLDivElement, DividerProps>(function Divider(props, ref) {
    const { orientation = "horizontal", flexItem = false, className, ...divProps } = props;

    return (
        <Separator
            {...divProps}
            ref={ref}
            orientation={orientation}
            className={cx(styles.root, className)}
            data-flex-item={flexItem ? "" : undefined}
        />
    );
});

Divider.displayName = "Divider";
