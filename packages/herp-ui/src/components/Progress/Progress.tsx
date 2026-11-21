import * as React from "react";
import { Progress } from "@base-ui/react/progress";
import { cx } from "../../utils/cx";
import styles from "./Progress.module.css";

/**
 * @file herp-ui LinearProgress and CircularProgress on Base UI Progress (`role="progressbar"`, its
 * value, min / max and the indeterminate state for screen readers), the counterparts of MUI's with
 * the same props (`variant` determinate / indeterminate, `value` 0–100, `color`, CircularProgress
 * `size`). The bar is 4px on a faint track, the circle a ring with a faint track; indeterminate the
 * bar's segment slides and the ring's arc turns (with reduced motion both pulse). Colours: `primary`
 * (the readable blue, so the ring reads at 3:1), `error`, `warning`, `success`, or `inherit` (the
 * current text colour, e.g. inside a button). Name them with `aria-label` (e.g. "Loading").
 */

export type ProgressColor = "primary" | "error" | "warning" | "success" | "inherit";

interface ProgressBaseProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "color"> {
    /** `indeterminate` (default: busy, no amount) or `determinate` (shows `value`). */
    variant?: "determinate" | "indeterminate";
    /** Done in percent, 0–100; only for `determinate`. */
    value?: number;
    /** Default `primary`. */
    color?: ProgressColor;
    /** Class on the root (layout only; the root has no outer margin). */
    className?: string;
}

export type LinearProgressProps = ProgressBaseProps;

function clamp(value: number | undefined): number {
    return Math.min(100, Math.max(0, value ?? 0));
}

/** A 4px bar: how far a task is, or that it is busy. */
export const LinearProgress = React.forwardRef<HTMLDivElement, LinearProgressProps>(function LinearProgress(props, ref) {
    const { variant = "indeterminate", value, color = "primary", className, ...divProps } = props;
    return (
        <Progress.Root
            {...divProps}
            ref={ref}
            value={variant === "determinate" ? clamp(value) : null}
            className={cx(styles.linear, className)}
            data-color={color}
        >
            <Progress.Track className={styles.track}>
                <Progress.Indicator className={styles.bar} />
            </Progress.Track>
        </Progress.Root>
    );
});

LinearProgress.displayName = "LinearProgress";

export interface CircularProgressProps extends ProgressBaseProps {
    /** Diameter in px; default 40 (as MUI). 20 fits beside text, 16 inside a small button. */
    size?: number;
}

const RADIUS = 18;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** A ring: busy (turning) or how far a task is (filled to `value`). */
export const CircularProgress = React.forwardRef<HTMLDivElement, CircularProgressProps>(function CircularProgress(props, ref) {
    const { variant = "indeterminate", value, color = "primary", size, className, style, ...divProps } = props;
    const determinate = variant === "determinate";
    const amount = clamp(value);
    const dash = determinate ? (amount / 100) * CIRCUMFERENCE : CIRCUMFERENCE / 4;
    return (
        <Progress.Root
            {...divProps}
            ref={ref}
            value={determinate ? amount : null}
            className={cx(styles.circular, className)}
            style={size !== undefined ? { ...style, width: size, height: size } : style}
            data-color={color}
        >
            <svg className={styles.svg} viewBox="0 0 44 44" aria-hidden="true" focusable="false">
                <circle className={styles.ringTrack} cx="22" cy="22" r={RADIUS} />
                <circle
                    className={styles.ringArc}
                    cx="22"
                    cy="22"
                    r={RADIUS}
                    strokeDasharray={`${dash} ${CIRCUMFERENCE}`}
                />
            </svg>
        </Progress.Root>
    );
});

CircularProgress.displayName = "CircularProgress";
