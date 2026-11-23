import * as React from "react";
import { Collapsible } from "@base-ui/react/collapsible";
import { cx } from "../../utils/cx";
import { Icon } from "../Icon/Icon";
import styles from "./SectionCard.module.css";

/**
 * @file herp-ui SectionCard: a titled group of fields on a detail or edit page, on Base UI
 * Collapsible, with the props the handover proposes: `icon`, `title`, `meta` (e.g. "+4 empty"),
 * `description`, `variant` (the yml values `card`, `bordered`, `section`), `collapsible`, `open`,
 * `onToggle`, plus the yml fieldset's toggle options: `expandedIcon` / `collapsedIcon` instead of the
 * chevron, `hideToggle` (the title folds the section) and `collapseDisabled` (nothing to fold with
 * right now, the content stays mounted). The header is one 32px row (16px icon,
 * title in bodyStrong, meta in caption, chevron); the content follows below. It replaces the look of the app's LayoutFieldset; which fields are
 * empty and how many stays the app's business.
 */

export interface SectionCardProps extends Omit<React.HTMLAttributes<HTMLElement>, "title"> {
    /** Material Icons name shown before the title. */
    icon?: string;
    /** The section title, already translated. */
    title: React.ReactNode;
    /** Heading element of the title; default `h2`. */
    titleComponent?: "h2" | "h3" | "h4";
    /** Small text after the title, e.g. "+4 empty". */
    meta?: React.ReactNode;
    /** One line under the header in the caption style. */
    description?: React.ReactNode;
    /** `card` (1px border, 4px corners, default), `bordered` (a rule above) or `section` (no frame). */
    variant?: "card" | "bordered" | "section";
    /** Adds the chevron that folds the content. */
    collapsible?: boolean;
    /** Controlled open state of a collapsible section. */
    open?: boolean;
    /** Initial open state when uncontrolled; default true. */
    defaultOpen?: boolean;
    /** Called with the new open state. */
    onToggle?: (open: boolean) => void;
    /** Accessible names of the chevron, already translated. */
    collapseLabel?: string;
    expandLabel?: string;
    /**
     * Material Icons names of the toggle instead of the chevron. Both set: swapped by state; only
     * one set: that icon, turned half a circle while open (as the chevron of the yml's fieldset).
     */
    expandedIcon?: string;
    collapsedIcon?: string;
    /** Leaves the toggle button out; the title folds the section instead. */
    hideToggle?: boolean;
    /**
     * A collapsible section that has nothing to fold right now: no toggle, and the title is plain
     * text. The section keeps the structure of a collapsible one, so its content is not mounted
     * again when this changes (switching `collapsible` itself does mount it again).
     */
    collapseDisabled?: boolean;
    children?: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

function hasContent(node: React.ReactNode): boolean {
    return node !== undefined && node !== null && node !== false && node !== "";
}

export const SectionCard = React.forwardRef<HTMLElement, SectionCardProps>(function SectionCard(props, ref) {
    const {
        icon,
        title,
        titleComponent = "h2",
        meta,
        description,
        variant = "card",
        collapsible = false,
        open,
        defaultOpen = true,
        onToggle,
        collapseLabel,
        expandLabel,
        expandedIcon,
        collapsedIcon,
        hideToggle = false,
        collapseDisabled = false,
        className,
        children,
        ...sectionProps
    } = props;
    const Title = titleComponent;
    const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
    const isOpen = open ?? uncontrolledOpen;

    // Both custom icons: swapped by state. One: that icon, turned while open. None: the chevron pair.
    const customIcon = expandedIcon && collapsedIcon ? undefined : expandedIcon || collapsedIcon;
    const toggleIcon = customIcon ?? (isOpen ? expandedIcon || "expand_less" : collapsedIcon || "expand_more");
    // Folding disabled: the same structure as a collapsible section, only without a trigger.
    const foldable = collapsible && !collapseDisabled;
    const titleToggles = foldable && hideToggle;

    const header = (
        <div className={styles.header}>
            {icon !== undefined && <Icon name={icon} size="sm" className={styles.icon} />}
            <Title className={styles.title}>
                {titleToggles
                    ? <Collapsible.Trigger className={styles.titleToggle}>{title}</Collapsible.Trigger>
                    : title}
            </Title>
            {hasContent(meta) && <span className={styles.meta}>{meta}</span>}
            {foldable && !hideToggle && (
                <Collapsible.Trigger
                    className={styles.toggle}
                    aria-label={isOpen ? collapseLabel : expandLabel}
                    data-turned={customIcon !== undefined && isOpen ? "" : undefined}
                >
                    <Icon name={toggleIcon} size="md" />
                </Collapsible.Trigger>
            )}
        </div>
    );

    const body = (
        <>
            {hasContent(description) && <p className={styles.description}>{description}</p>}
            <div className={styles.content}>{children}</div>
        </>
    );

    if (!collapsible) {
        return (
            <section {...sectionProps} ref={ref} className={cx(styles.root, className)} data-variant={variant}>
                {header}
                {body}
            </section>
        );
    }

    return (
        <Collapsible.Root
            open={isOpen}
            onOpenChange={(next: boolean) => {
                setUncontrolledOpen(next);
                onToggle?.(next);
            }}
            render={<section {...sectionProps} ref={ref} className={cx(styles.root, className)} data-variant={variant} />}
        >
            {header}
            <Collapsible.Panel className={styles.panel} keepMounted>
                {body}
            </Collapsible.Panel>
        </Collapsible.Root>
    );
});

SectionCard.displayName = "SectionCard";
