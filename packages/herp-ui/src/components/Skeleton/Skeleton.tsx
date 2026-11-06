import * as React from "react";
import { cx } from "../../utils/cx";
import styles from "./Skeleton.module.css";

/**
 * @file herp-ui Skeleton: a grey placeholder while content loads, the counterpart of MUI's Skeleton
 * with `variant` (text, rectangular, rounded, circular), `width` and `height` (numbers are pixels).
 * It pulses gently, and stands still for people who prefer less motion. Hidden from assistive
 * technology: the loading region announces itself (e.g. `aria-busy`).
 */

export interface SkeletonProps extends React.HTMLAttributes<HTMLSpanElement> {
    /** `text` (default: one line of body text), `rectangular`, `rounded` (4px) or `circular`. */
    variant?: "text" | "rectangular" | "rounded" | "circular";
    /** Width; a number is pixels. Default: the full width (text, rectangular, rounded). */
    width?: number | string;
    /** Height; a number is pixels. Default: one text line. */
    height?: number | string;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

function toLength(value: number | string | undefined): string | undefined {
    return typeof value === "number" ? `${value}px` : value;
}

export const Skeleton = React.forwardRef<HTMLSpanElement, SkeletonProps>(function Skeleton(props, ref) {
    const { variant = "text", width, height, className, style, ...spanProps } = props;

    return (
        <span
            {...spanProps}
            ref={ref}
            aria-hidden="true"
            className={cx(styles.root, className)}
            data-variant={variant}
            style={{ ...style, width: toLength(width), height: toLength(height) }}
        />
    );
});

Skeleton.displayName = "Skeleton";
