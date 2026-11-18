import React from "react";
import styles from "./Section.module.css";

/**
 * @file Frame of a section (a page in a tab): a column filling the tab, the page header on top and
 * the scrolling content below. A page host hands in the place of its layout's sidebar rail (`rail`),
 * which then sits right of the whole page, beside the page header, over the full height of the tab.
 */

type Props = {
    children: React.ReactNode;
    /** The place of the sidebar rail (`usePageHostTargets().sidebarRail`), right of the page. */
    rail?: React.ReactNode;
}

export default function Section (props: Props) {
    const { children, rail } = props;

    if (rail === undefined || rail === null) {
        return <div className={styles.root}>{children}</div>;
    }
    return (
        <div className={styles.withRail}>
            <div className={styles.page}>{children}</div>
            {rail}
        </div>
    );
}
