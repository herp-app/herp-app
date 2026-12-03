import * as React from "react";
import { cx } from "../../utils/cx";
import styles from "./Badge.module.css";

/**
 * @file herp-ui Badge: a count or a dot on the top-right corner of its child, the counterpart of
 * MUI's Badge with the same props (`badgeContent`, `color`, `variant`, `max`, `invisible`,
 * `showZero`, `anchorOrigin`). Counts above `max` read "max+". Two Badges nest on one child, e.g. the
 * merged inbox: a red count top-right and a dot bottom-right. `pulse` lets a dot send out waves (three
 * rings every 2 seconds, pure CSS, still under reduced motion). The badge is decorative (`aria-hidden`): the child's
 * own label has to carry the number, e.g. "Inbox: 2 tasks".
 */

export interface BadgeProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, "color"> {
    /** The count (or short text); nothing renders for 0 unless `showZero`. */
    badgeContent?: React.ReactNode;
    /** `error` (default, red: things to act on), `primary` or `neutral`. */
    color?: "error" | "primary" | "neutral";
    /** `standard` shows the content, `dot` only a small dot. */
    variant?: "standard" | "dot";
    /** Highest number shown; above it the badge reads "max+". Default 99. */
    max?: number;
    /** Hides the badge. */
    invisible?: boolean;
    /** Shows a 0 count. */
    showZero?: boolean;
    /** Lets a dot pulse: every 2 seconds three rings in its colour spread out and fade. Dot variant only. */
    pulse?: boolean;
    /** The corner it sits on; default top-right. */
    anchorOrigin?: { vertical: "top" | "bottom"; horizontal: "left" | "right" };
    /** The element the badge sits on, e.g. an IconButton. */
    children?: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(function Badge(props, ref) {
    const {
        badgeContent,
        color = "error",
        variant = "standard",
        max = 99,
        invisible = false,
        showZero = false,
        pulse = false,
        anchorOrigin,
        className,
        children,
        ...spanProps
    } = props;

    const content = typeof badgeContent === "number" && badgeContent > max ? `${max}+` : badgeContent;
    const isZero = badgeContent === 0 || badgeContent === "0";
    const empty = badgeContent === undefined || badgeContent === null || badgeContent === "" || (isZero && !showZero);
    const hidden = invisible || (variant === "standard" && empty);
    const pulsing = pulse && variant === "dot";

    return (
        <span {...spanProps} ref={ref} className={cx(styles.root, className)}>
            {children}
            {!hidden && (
                <span
                    className={styles.badge}
                    data-color={color}
                    data-variant={variant}
                    data-vertical={anchorOrigin?.vertical ?? "top"}
                    data-horizontal={anchorOrigin?.horizontal ?? "right"}
                    data-pulse={pulsing ? "" : undefined}
                    aria-hidden="true"
                >
                    {variant === "standard" ? content : null}
                    {pulsing && (
                        <>
                            <span className={styles.wave} />
                            <span className={styles.wave} />
                            <span className={styles.wave} />
                        </>
                    )}
                </span>
            )}
        </span>
    );
});

Badge.displayName = "Badge";
