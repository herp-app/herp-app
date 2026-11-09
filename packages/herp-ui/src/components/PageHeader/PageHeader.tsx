import * as React from "react";
import { cx } from "../../utils/cx";
import styles from "./PageHeader.module.css";

/**
 * @file herp-ui PageHeader: the head of a page, with the props the handover proposes: `breadcrumb`
 * above the title, `media` (a picture) beside it, `title` in the title text style, `subtitle`, `meta`
 * under the title (chips, "Variant of …") and `actions` on the right. It has no MUI counterpart; it
 * replaces the look of the app's SectionHeader, which keeps its breadcrumb logic and action portal
 * and passes their output in. The actions wrap below the title on narrow pages.
 */

export interface PageHeaderProps extends Omit<React.HTMLAttributes<HTMLElement>, "title"> {
    /** Path above the title, usually a Breadcrumbs. */
    breadcrumb?: React.ReactNode;
    /** Picture or avatar to the left of the title. */
    media?: React.ReactNode;
    /** The page title, already translated. */
    title: React.ReactNode;
    /** Heading element of the title; default `h1`. */
    titleComponent?: "h1" | "h2" | "h3";
    /** `medium` (default): the title in the title style; `small`: in the heading style, for a page
     *  embedded in another page (e.g. the detail pane beside a list). */
    size?: "medium" | "small";
    /** One line under the title in the muted body style. */
    subtitle?: React.ReactNode;
    /** Under the title: chips, the parent record, key states. */
    meta?: React.ReactNode;
    /** Buttons on the right. */
    actions?: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

function hasContent(node: React.ReactNode): boolean {
    return node !== undefined && node !== null && node !== false && node !== "";
}

export const PageHeader = React.forwardRef<HTMLElement, PageHeaderProps>(function PageHeader(props, ref) {
    const { breadcrumb, media, title, titleComponent = "h1", size = "medium", subtitle, meta, actions, className, ...headerProps } = props;
    const Title = titleComponent;

    return (
        <header {...headerProps} ref={ref} className={cx(styles.root, className)} data-size={size}>
            {hasContent(media) && <div className={styles.media}>{media}</div>}
            <div className={styles.main}>
                {hasContent(breadcrumb) && <div className={styles.breadcrumb}>{breadcrumb}</div>}
                <Title className={styles.title}>{title}</Title>
                {hasContent(subtitle) && <p className={styles.subtitle}>{subtitle}</p>}
                {hasContent(meta) && <div className={styles.meta}>{meta}</div>}
            </div>
            {hasContent(actions) && <div className={styles.actions}>{actions}</div>}
        </header>
    );
});

PageHeader.displayName = "PageHeader";
