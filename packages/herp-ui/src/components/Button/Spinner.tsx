import * as React from "react";
import { cx } from "../../utils/cx";
import styles from "./Spinner.module.css";

/**
 * @file Internal busy indicator of herp-ui's Button: a rotating ring in the current text colour,
 * sized like an `md` icon. Decorative; the button announces the busy state with `aria-busy`. Not
 * exported: a standalone Progress / Spinner component comes later.
 */

export interface SpinnerProps {
    /** Class on the root (placement inside the button). */
    className?: string;
}

export function Spinner({ className }: SpinnerProps) {
    return (
        <svg className={cx(styles.spinner, className)} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <circle className={styles.track} cx="10" cy="10" r="8" />
            <circle className={styles.arc} cx="10" cy="10" r="8" />
        </svg>
    );
}
