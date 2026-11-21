import * as React from "react";
import { Collapsible } from "@base-ui/react/collapsible";
import { cx } from "../../utils/cx";
import styles from "./Collapse.module.css";

/**
 * @file herp-ui Collapse: shows or hides its content with a height transition, on Base UI
 * Collapsible, the counterpart of MUI's Collapse with `in`. The trigger lives with the caller (a
 * menu group, a section header), so only the panel is rendered; the caller sets `aria-expanded` on
 * its trigger. Content stays mounted while hidden, as in MUI, unless `unmountOnExit`.
 */

export interface CollapseProps extends React.HTMLAttributes<HTMLDivElement> {
    /** Shown when true. */
    in: boolean;
    /** Removes the content from the page while hidden. */
    unmountOnExit?: boolean;
    children?: React.ReactNode;
    /** Class on the panel (layout only; no outer margin). */
    className?: string;
}

export const Collapse = React.forwardRef<HTMLDivElement, CollapseProps>(function Collapse(props, ref) {
    const { in: open, unmountOnExit = false, className, children, ...divProps } = props;

    return (
        <Collapsible.Root open={open}>
            <Collapsible.Panel
                {...divProps}
                ref={ref}
                className={cx(styles.panel, className)}
                keepMounted={!unmountOnExit}
            >
                {children}
            </Collapsible.Panel>
        </Collapsible.Root>
    );
});

Collapse.displayName = "Collapse";
