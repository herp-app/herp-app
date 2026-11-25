import * as React from "react";
import { Accordion } from "@base-ui/react/accordion";
import { cx } from "../../utils/cx";
import { Badge } from "../Badge/Badge";
import { Icon } from "../Icon/Icon";
import { IconButton } from "../IconButton/IconButton";
import { Tooltip } from "../Tooltip/Tooltip";
import styles from "./SidebarRail.module.css";

/**
 * @file herp-ui SidebarRail: the configurable right rail of a page (Johannes and the designer,
 * 2026-11-12/17), the successor of the ActivityRail. Open, it is a paper column with a slim top bar
 * holding the collapse button, its sections as an accordion on Base UI Accordion — only one section
 * open at a time, each with a header (icon, title, count, chevron — the chevrons of all sections in
 * one column; a section's own buttons, e.g. the reading order, belong in its content; one small
 * `action`, e.g. a ⋮ menu for the record the section shows, may sit in the header before the
 * chevron, beside the header's button and not inside it) and a body as
 * tall as its content, at most the rail's room, then scrolling, with the closed sections right below
 * — and a fixed footer (e.g. created / updated). Collapsed, it is a 48px
 * strip: the expand button and one button per section, its icon carrying the count as a badge; a
 * click opens the rail on that section. A closed section's content is unmounted unless the section
 * is kept mounted (`keepMounted`): then it stays in the tree, hidden, also while the rail is
 * collapsed, and does not mount again when the rail opens. The width comes from the app's
 * resizable sidebar.
 */

/** One section of the rail: a header and its content. */
export interface SidebarRailSection {
    /** Stable key of the section. */
    id: string;
    /** The section's title, already translated (e.g. "Activity"). */
    title: React.ReactNode;
    /** Material Icons name before the title and on the collapsed strip; default "view_sidebar". */
    icon?: string;
    /** Number of entries: shown in the header and as a badge on the strip icon. */
    count?: number;
    /** Text for the count, already translated (e.g. "3 events"): its accessible name and the strip tooltip;
     *  the header shows the number only. Default the number. */
    countLabel?: string;
    /**
     * One small control in the section's header between the title and the chevron, e.g. a small
     * IconButton that opens a ⋮ menu. It is not part of the header's button, so a press on it does
     * not open or close the section. Not shown on the collapsed strip.
     */
    action?: React.ReactNode;
    /** The section's content. */
    children?: React.ReactNode;
    /** Keep the content mounted (hidden) while the section is closed or the rail collapsed, e.g. for
     *  form fields that must stay registered; default unmounted, so a closed section loads nothing. */
    keepMounted?: boolean;
}

export interface SidebarRailProps extends Omit<React.HTMLAttributes<HTMLElement>, "title"> {
    /** The sections, in order. */
    sections: ReadonlyArray<SidebarRailSection>;
    /** Controlled open section (`null`: none open); leave `undefined` for an uncontrolled rail. */
    openSection?: string | null;
    /** Initially open section when uncontrolled; default the first one. */
    defaultOpenSection?: string | null;
    /** Called with the section that is now open (`null` when the open one was closed). */
    onOpenSectionChange?: (id: string | null) => void;
    /** Shows the 48px strip instead of the rail. */
    collapsed?: boolean;
    /** Called with the wanted state when the collapse / expand button or a strip icon is pressed. */
    onCollapse?: (collapsed: boolean) => void;
    /** Accessible names of the collapse and expand buttons, already translated. */
    collapseLabel?: string;
    expandLabel?: string;
    /** Fixed content below the sections (e.g. created / updated); not part of any section. */
    footer?: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

function hasContent(node: React.ReactNode): boolean {
    return node !== undefined && node !== null && node !== false && node !== "";
}

export const SidebarRail = React.forwardRef<HTMLElement, SidebarRailProps>(function SidebarRail(props, ref) {
    const {
        sections,
        openSection,
        defaultOpenSection,
        onOpenSectionChange,
        collapsed = false,
        onCollapse,
        collapseLabel,
        expandLabel,
        footer,
        className,
        ...asideProps
    } = props;
    const [uncontrolledOpen, setUncontrolledOpen] = React.useState<string | null>(
        defaultOpenSection !== undefined ? defaultOpenSection : sections[0]?.id ?? null,
    );
    const open = openSection !== undefined ? openSection : uncontrolledOpen;
    const setOpen = (id: string | null) => {
        setUncontrolledOpen(id);
        onOpenSectionChange?.(id);
    };

    // Collapsed, the strip shows and the sections stay in the tree, hidden: a kept-mounted section
    // keeps its content mounted, and nothing mounts again when the rail opens. No section is open
    // while collapsed, so the content of the other sections is not loaded.
    const strip = collapsed ? (
        <>
            {onCollapse !== undefined && (
                <Tooltip title={expandLabel ?? ""} placement="left">
                    <IconButton onClick={() => onCollapse(false)} aria-label={expandLabel}><Icon name="first_page" size="md" /></IconButton>
                </Tooltip>
            )}
            {sections.map((section) => {
                const countText = section.countLabel ?? (section.count !== undefined ? String(section.count) : undefined);
                return (
                    <Tooltip key={section.id} title={countText !== undefined ? <>{section.title} · {countText}</> : section.title} placement="left">
                        {/* The count sits on its icon as a badge, so it reads as that section's number
                            even with several sections on the strip (designer, 2026-11-17). */}
                        <button
                            type="button"
                            className={styles.stripItem}
                            onClick={() => {
                                setOpen(section.id);
                                onCollapse?.(false);
                            }}
                        >
                            <Badge badgeContent={section.count} color="neutral" max={99}>
                                <span className={styles.stripIcon}><Icon name={section.icon ?? "view_sidebar"} size="md" /></span>
                            </Badge>
                        </button>
                    </Tooltip>
                );
            })}
        </>
    ) : null;

    return (
        <aside {...asideProps} ref={ref} className={cx(styles.root, className)} data-collapsed={collapsed ? "" : undefined}>
            {strip}
            <div className={styles.body} hidden={collapsed}>
                {onCollapse !== undefined && (
                    <div className={styles.toolbar}>
                        <Tooltip title={collapseLabel ?? ""} placement="left">
                            <IconButton size="small" onClick={() => onCollapse(true)} aria-label={collapseLabel}><Icon name="last_page" size="md" /></IconButton>
                        </Tooltip>
                    </div>
                )}
                <Accordion.Root
                    className={styles.sections}
                    value={!collapsed && open !== null ? [open] : []}
                    onValueChange={(value: string[]) => setOpen(value[0] ?? null)}
                >
                    {sections.map((section) => {
                        const countText = section.countLabel ?? (section.count !== undefined ? String(section.count) : undefined);
                        const hasAction = hasContent(section.action);
                        return (
                            <Accordion.Item key={section.id} value={section.id} className={styles.section}>
                                <Accordion.Header className={styles.header} data-has-action={hasAction ? "" : undefined}>
                                    <Accordion.Trigger className={styles.trigger}>
                                        <Icon name={section.icon ?? "view_sidebar"} size="sm" className={styles.icon} />
                                        <span className={styles.title}>{section.title}</span>
                                        {/* Only the number shows; the title says what is counted (designer, 2026-11-17).
                                            The count label names it for screen readers. */}
                                        {section.count !== undefined && <span className={styles.count} aria-label={countText}>{section.count}</span>}
                                        {/* The room of the section's action: the action itself lies over it (below),
                                            so the chevron stays in the column of all chevrons. */}
                                        {hasAction && <span className={styles.actionRoom} aria-hidden="true" />}
                                        <Icon name="expand_more" size="md" className={styles.chevron} />
                                    </Accordion.Trigger>
                                    {hasAction && <span className={styles.action}>{section.action}</span>}
                                </Accordion.Header>
                                <Accordion.Panel className={styles.panel} keepMounted={section.keepMounted === true}>{section.children}</Accordion.Panel>
                            </Accordion.Item>
                        );
                    })}
                </Accordion.Root>
                {hasContent(footer) && <div className={styles.footer}>{footer}</div>}
            </div>
        </aside>
    );
});

SidebarRail.displayName = "SidebarRail";
