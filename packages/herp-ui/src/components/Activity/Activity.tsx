import * as React from "react";
import { cx } from "../../utils/cx";
import { Icon } from "../Icon/Icon";
import styles from "./Activity.module.css";

/**
 * @file herp-ui ActivityGroup and ActivityItem: the content of an activity section of the SidebarRail
 * (e.g. the timeline). ActivityGroup is a heading (e.g. a month) over a list of ActivityItems; an
 * ActivityItem is one event: an icon in a circle, its text and a meta line (who, when).
 */

export interface ActivityGroupProps extends React.HTMLAttributes<HTMLDivElement> {
    /** The group's heading, already translated (e.g. "October 2026"). */
    label: React.ReactNode;
    /** ActivityItems. */
    children: React.ReactNode;
    className?: string;
}

/** A heading over a list of events. */
export const ActivityGroup = React.forwardRef<HTMLDivElement, ActivityGroupProps>(function ActivityGroup(props, ref) {
    const { label, className, children, ...divProps } = props;
    return (
        <div {...divProps} ref={ref} className={cx(styles.group, className)}>
            <div className={styles.groupLabel}>{label}</div>
            <ol className={styles.list}>{children}</ol>
        </div>
    );
});

ActivityGroup.displayName = "ActivityGroup";

export interface ActivityItemProps extends React.LiHTMLAttributes<HTMLLIElement> {
    /** Material Icons name of the event kind. */
    icon: string;
    /** Who and when, already formatted (e.g. "19.10.2026, 12:54 · integrator.herp.app"). */
    meta?: React.ReactNode;
    /** The event text, links included. */
    children: React.ReactNode;
    className?: string;
}

/** One event: an icon in a circle, its text and a meta line. */
export const ActivityItem = React.forwardRef<HTMLLIElement, ActivityItemProps>(function ActivityItem(props, ref) {
    const { icon, meta, className, children, ...itemProps } = props;
    return (
        <li {...itemProps} ref={ref} className={cx(styles.item, className)}>
            <span className={styles.itemIcon}><Icon name={icon} size="sm" /></span>
            <span className={styles.itemText}>
                <span className={styles.itemBody}>{children}</span>
                {meta !== undefined && meta !== null && <span className={styles.itemMeta}>{meta}</span>}
            </span>
        </li>
    );
});

ActivityItem.displayName = "ActivityItem";
