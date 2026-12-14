import * as React from "react";
import { cx } from "../../utils/cx";
import type { AccentColor } from "../../utils/accent";
import { Icon } from "../Icon/Icon";
import styles from "./FlowNode.module.css";

/**
 * @file herp-ui FlowNode: the face of a node on a flow canvas (the workflow designer), a card on the
 * surface colour like the kanban cards instead of a fully coloured block (designer, 2026-11-20). The
 * node's kind shows as an icon square tinted in its accent colour, named by `kind` as its tooltip and
 * accessible name; the title stands alone (designer, 2026-11-20); settings go into `details` (usually small chips), an author note into `comment`. `selected`
 * draws the primary outline, `error` a red border with the message below, `dimmed` fades it (a node
 * a traced run never reached). Purely visual: connection handles, dragging and selection belong to the
 * canvas library in the app.
 */

export interface FlowNodeProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "title" | "color"> {
    /** Material Icons name of the node's kind. */
    icon: string;
    /** Accent colour of the kind (icon square); default `grey`. */
    color?: AccentColor;
    /** The node's kind ("Trigger"), already translated: tooltip and accessible name of the icon. */
    kind?: string;
    /** The node's name, already translated. */
    title: React.ReactNode;
    /** Settings under the title, usually small chips. */
    details?: React.ReactNode;
    /** An author note under the title, in italics. */
    comment?: React.ReactNode;
    /** Selected on the canvas: primary outline. */
    selected?: boolean;
    /** Error message: red border and the message under the card. */
    error?: React.ReactNode;
    /** Faded, e.g. not reached by a traced run. */
    dimmed?: boolean;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

function hasContent(node: React.ReactNode): boolean {
    return node !== undefined && node !== null && node !== false && node !== "";
}

export const FlowNode = React.forwardRef<HTMLDivElement, FlowNodeProps>(function FlowNode(props, ref) {
    const { icon, color = "grey", kind, title, details, comment, selected = false, error, dimmed = false, className, ...divProps } = props;
    const invalid = hasContent(error);

    return (
        <div
            {...divProps}
            ref={ref}
            className={cx(styles.root, className)}
            data-accent={color}
            data-selected={selected ? "" : undefined}
            data-invalid={invalid ? "" : undefined}
            data-dimmed={dimmed ? "" : undefined}
        >
            <div className={styles.card}>
                <span className={styles.icon} title={kind} role={kind ? "img" : undefined} aria-label={kind} aria-hidden={kind ? undefined : true}>
                    <Icon name={icon} size="md" />
                </span>
                <div className={styles.body}>
                    <span className={styles.title}>{title}</span>
                    {hasContent(comment) && <span className={styles.comment}>{comment}</span>}
                    {hasContent(details) && <div className={styles.details}>{details}</div>}
                </div>
            </div>
            {invalid && <span className={styles.error}>{error}</span>}
        </div>
    );
});

FlowNode.displayName = "FlowNode";
