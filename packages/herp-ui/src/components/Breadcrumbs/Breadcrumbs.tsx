import * as React from "react";
import { cx } from "../../utils/cx";
import styles from "./Breadcrumbs.module.css";

/**
 * @file herp-ui Breadcrumbs: the path to the current page, the counterpart of MUI's Breadcrumbs with
 * `separator` and the items as children (Links, the last one usually plain Text). A `<nav>` holding
 * an ordered list; the separators are hidden from assistive technology. In the caption text style
 * and the muted colour, so it sits quietly above a page title. Pass a translated `aria-label`.
 */

export interface BreadcrumbsProps extends React.HTMLAttributes<HTMLElement> {
    /** Between the items; default "/". */
    separator?: React.ReactNode;
    /** Accessible name of the navigation, already translated (e.g. "Breadcrumb"). */
    "aria-label"?: string;
    /** The items: Links and, last, the current page. */
    children: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const Breadcrumbs = React.forwardRef<HTMLElement, BreadcrumbsProps>(function Breadcrumbs(props, ref) {
    const { separator = "/", className, children, ...navProps } = props;
    // toArray drops null / false children and gives each item a key.
    const items = React.Children.toArray(children);

    return (
        <nav {...navProps} ref={ref} className={cx(styles.root, className)}>
            <ol className={styles.list}>
                {items.map((item, index) => (
                    <React.Fragment key={React.isValidElement(item) && item.key !== null ? item.key : String(index)}>
                        {index > 0 && <li className={styles.separator} aria-hidden="true">{separator}</li>}
                        <li className={styles.item}>{item}</li>
                    </React.Fragment>
                ))}
            </ol>
        </nav>
    );
});

Breadcrumbs.displayName = "Breadcrumbs";
