import React, { useState } from "react";
import RecordDockColumn from "../../app/modal/RecordDockColumn";
import { RecordDockProvider } from "../../app/modal/RecordWindow";
import { useElementWidth } from "../../utils/useElementWidth";
import styles from "./Section.module.css";

/**
 * @file Frame of a section (a page in a tab): a column filling the tab, the page header on top and
 * the scrolling content below. A page host hands in the place of its layout's sidebar rail (`rail`),
 * which then sits right of the whole page, beside the page header, over the full height of the tab.
 * A page in a tab (one with a rail place) also has a record column: a record window opened from the
 * page (`RecordWindow`) docks between the page and the rail, at its own width; in a tab narrower than
 * `OVERLAY_BELOW` it covers the page instead.
 */

/** Below this tab width page and record column do not fit side by side: the column covers the page. */
const OVERLAY_BELOW = 840;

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
    return <RecordDockProvider><SectionWithRail rail={rail}>{children}</SectionWithRail></RecordDockProvider>;
}

/** A page in a tab: the page, its record column (while a record is docked) and the rail place. */
function SectionWithRail ({ children, rail }: { children: React.ReactNode; rail: React.ReactNode }) {
    const [row, setRow] = useState<HTMLDivElement | null>(null);
    const width = useElementWidth(row);
    const overlay = width !== undefined && width < OVERLAY_BELOW;
    return (
        <div ref={setRow} className={styles.withRail}>
            <div className={styles.page}>{children}</div>
            <RecordDockColumn overlay={overlay ? "page" : false} rowWidth={width} />
            {rail}
        </div>
    );
}
