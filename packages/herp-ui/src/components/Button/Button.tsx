import * as React from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { cx } from "../../utils/cx";
import { Spinner } from "./Spinner";
import styles from "./Button.module.css";

/**
 * @file herp-ui Button: a labelled action on Base UI Button, the counterpart of MUI's Button and
 * LoadingButton with the same prop names (`variant` text / outlined / contained, `color`, `size`,
 * `startIcon`, `endIcon`, `fullWidth`, `loading`). Labels are sentence case (no uppercase), corners
 * are 4px (corner rule A), the focus ring is the kit's one 2px ring. `type` defaults to "button" as
 * in MUI. While `loading`, the button is disabled but keeps focus, shows a spinner in place of the
 * start icon (or over the label) and sets `aria-busy`. `focusableWhenDisabled` keeps a disabled
 * button reachable, so a Tooltip can give the reason it is disabled.
 */

export interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "color"> {
    /** Look: `text` (default, as in MUI), `outlined` or `contained`. */
    variant?: "text" | "outlined" | "contained";
    /** Tone: `primary` (default), `error`, `warning` or `inherit` (neutral, takes the surrounding colour). */
    color?: "primary" | "error" | "warning" | "inherit";
    /** Height: `small` (32px), `medium` (36px, default) or `large` (40px); larger in the comfortable density. */
    size?: "small" | "medium" | "large";
    /** Icon before the label, usually `<Icon name="…" size="md" />`. */
    startIcon?: React.ReactNode;
    /** Icon after the label. */
    endIcon?: React.ReactNode;
    /** Takes the full width of its container. */
    fullWidth?: boolean;
    /** Busy: disabled but focusable, with a spinner; replaces MUI's LoadingButton. */
    loading?: boolean;
    /**
     * Keeps a disabled button focusable and hoverable (`aria-disabled` instead of `disabled`), so a
     * Tooltip around it can say why it is disabled; clicks still do nothing. Replaces MUI's `<span>`
     * wrapper around a disabled button.
     */
    focusableWhenDisabled?: boolean;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(props, ref) {
    const {
        variant = "text",
        color = "primary",
        size = "medium",
        startIcon,
        endIcon,
        fullWidth = false,
        loading = false,
        focusableWhenDisabled = false,
        disabled = false,
        type = "button",
        className,
        children,
        ...buttonProps
    } = props;

    const hasStartIcon = startIcon !== undefined && startIcon !== null && startIcon !== false;
    const hasEndIcon = endIcon !== undefined && endIcon !== null && endIcon !== false;

    return (
        <BaseButton
            {...buttonProps}
            ref={ref}
            type={type}
            disabled={disabled || loading}
            focusableWhenDisabled={loading || focusableWhenDisabled}
            aria-busy={loading || undefined}
            className={cx(styles.root, className)}
            data-variant={variant}
            data-color={color}
            data-size={size}
            data-full-width={fullWidth ? "" : undefined}
            data-loading={loading ? "" : undefined}
        >
            {hasStartIcon && (
                <span className={styles.icon} data-position="start">
                    {loading ? <Spinner /> : startIcon}
                </span>
            )}
            <span className={styles.label} data-hidden={loading && !hasStartIcon ? "" : undefined}>{children}</span>
            {loading && !hasStartIcon && <Spinner className={styles.centredSpinner} />}
            {hasEndIcon && <span className={styles.icon} data-position="end">{endIcon}</span>}
        </BaseButton>
    );
});

Button.displayName = "Button";
