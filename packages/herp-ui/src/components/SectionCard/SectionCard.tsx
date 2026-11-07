import * as React from "react";
import { Collapsible } from "@base-ui/react/collapsible";
import { cx } from "../../utils/cx";
import { Icon } from "../Icon/Icon";
import styles from "./SectionCard.module.css";

/**
 * @file herp-ui SectionCard: a titled group of fields on a detail or edit page, on Base UI
 * Collapsible, with the props the handover proposes: `icon`, `title`, `meta` (e.g. "+4 empty"),
 * `description`, `variant` (the yml values `card`, `bordered`, `section`), `collapsible`, `open`,
 * `onToggle`. The header is one 32px row (16px icon, title in bodyStrong, meta in caption, chevron);
 * the content follows below. It replaces the look of the app's LayoutFieldset; which fields are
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
        className,
        children,
        ...sectionProps
    } = props;
    const Title = titleComponent;
    const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
    const isOpen = open ?? uncontrolledOpen;

    const header = (
        <div className={styles.header}>
            {icon !== undefined && <Icon name={icon} size="sm" className={styles.icon} />}
            <Title className={styles.title}>{title}</Title>
            {hasContent(meta) && <span className={styles.meta}>{meta}</span>}
            {collapsible && (
                <Collapsible.Trigger
                    className={styles.toggle}
                    aria-label={isOpen ? collapseLabel : expandLabel}
                >
                    <Icon name={isOpen ? "expand_less" : "expand_more"} size="md" />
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
