import * as React from "react";
import { cx } from "../../utils/cx";
import { Badge } from "../Badge/Badge";
import { Icon } from "../Icon/Icon";
import { IconButton } from "../IconButton/IconButton";
import { Tooltip } from "../Tooltip/Tooltip";
import styles from "./ActivityRail.module.css";

/**
 * @file herp-ui ActivityRail, ActivityGroup and ActivityItem: the activity rail on the right of a
 * detail page (Improvement 14), with the props the handover proposes: `title`, `icon`, `count`,
 * `collapsed`, `onCollapse`, the content as children and a `footer`. Open, it is a paper column with a
 * 40px header (icon, title, count, `actions`, the collapse button), a scrolling body and a footer;
 * collapsed, a 48px strip with the expand button and the icon carrying the count as a badge (the title
 * and count as its tooltip). The width comes from the
 * app's resizable sidebar. ActivityGroup is a heading (e.g. a month) over a list of ActivityItems;
 * an ActivityItem is one event: an icon in a circle, its text and a meta line (who, when).
 */

export interface ActivityRailProps extends Omit<React.HTMLAttributes<HTMLElement>, "title"> {
    /** The rail's title, already translated (e.g. "Activity"). */
    title: React.ReactNode;
    /** Material Icons name before the title; default "history". */
    icon?: string;
    /** Number of events, shown after the title and on the collapsed strip. */
    count?: number;
    /** Text for the count, already translated (e.g. "3 events"); default the number. */
    countLabel?: string;
    /** Shows the 48px strip instead of the rail. */
    collapsed?: boolean;
    /** Called with the wanted state when the collapse / expand button is pressed. */
    onCollapse?: (collapsed: boolean) => void;
    /** Accessible names of the collapse and expand buttons, already translated. */
    collapseLabel?: string;
    expandLabel?: string;
    /** Buttons in the header before the collapse button (e.g. the reading order). */
    actions?: React.ReactNode;
    /** Content below the scrolling body (e.g. created / updated). */
    footer?: React.ReactNode;
    children?: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const ActivityRail = React.forwardRef<HTMLElement, ActivityRailProps>(function ActivityRail(props, ref) {
    const {
        title,
        icon = "history",
        count,
        countLabel,
        collapsed = false,
        onCollapse,
        collapseLabel,
        expandLabel,
        actions,
        footer,
        className,
        children,
        ...asideProps
    } = props;
    const countText = countLabel ?? (count !== undefined ? String(count) : undefined);

    if (collapsed) {
        return (
            <aside {...asideProps} ref={ref} className={cx(styles.root, className)} data-collapsed="">
                {onCollapse !== undefined && (
                    <Tooltip title={expandLabel ?? ""} placement="left">
                        <IconButton onClick={() => onCollapse(false)} aria-label={expandLabel}><Icon name="first_page" size="md" /></IconButton>
                    </Tooltip>
                )}
                {/* The count sits on its icon as a badge, so it reads as that section's number even
                    when more sections join the strip (designer, 2026-11-17). */}
                <Tooltip title={countText !== undefined ? <>{title} · {countText}</> : title} placement="left">
                    <span className={styles.stripItem} tabIndex={0} aria-label={countText !== undefined ? `${typeof title === "string" ? title : ""} ${countText}`.trim() : undefined}>
                        <Badge badgeContent={count} color="neutral" max={99}>
                            {/* A 32px box like an icon button's: the badge sits on its corner, not on the glyph. */}
                            <span className={styles.stripIcon}><Icon name={icon} size="md" /></span>
                        </Badge>
                    </span>
                </Tooltip>
            </aside>
        );
    }

    return (
        <aside {...asideProps} ref={ref} className={cx(styles.root, className)}>
            <div className={styles.header}>
                <Icon name={icon} size="sm" className={styles.icon} />
                <h2 className={styles.title}>{title}</h2>
                {countText !== undefined && <span className={styles.count}>{countText}</span>}
                {actions}
                {onCollapse !== undefined && (
                    <Tooltip title={collapseLabel ?? ""} placement="left">
                        <IconButton onClick={() => onCollapse(true)} aria-label={collapseLabel}><Icon name="last_page" size="md" /></IconButton>
                    </Tooltip>
                )}
            </div>
            <div className={styles.body}>{children}</div>
            {footer !== undefined && footer !== null && <div className={styles.footer}>{footer}</div>}
        </aside>
    );
});

ActivityRail.displayName = "ActivityRail";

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
