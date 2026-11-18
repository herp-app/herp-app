import * as React from "react";
import { cx } from "../../utils/cx";
import { Icon } from "../Icon/Icon";
import { IconButton } from "../IconButton/IconButton";
import styles from "./Alert.module.css";

/**
 * @file herp-ui Alert: a short message in a tinted box, the counterpart of MUI's Alert with the same
 * props (`severity`, `variant` standard / outlined, `icon`, `action`, `onClose`, `closeText`) and
 * `AlertTitle` for a bold first line. The severity sets the ground, the text and the icon. Errors and
 * warnings are announced at once (`role="alert"`), info and success politely (`role="status"`); a
 * `role` prop overrides it. No `filled` variant: nothing in herp uses it (see PROTOCOL.md).
 */

export type AlertSeverity = "success" | "info" | "warning" | "error";

const DEFAULT_ICONS: Record<AlertSeverity, string> = {
    success: "check_circle_outline",
    info: "info_outline",
    warning: "warning_amber",
    error: "error_outline",
};

export interface AlertProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
    /** Colour, icon and urgency; default `success` (as MUI). */
    severity?: AlertSeverity;
    /** `standard` (tinted ground, default) or `outlined` (a 1px border in the severity colour, no ground). */
    variant?: "standard" | "outlined";
    /** Own icon in place of the severity's; `false` shows none. */
    icon?: React.ReactNode | false;
    /** Content on the right, e.g. a Button; replaces the close button. */
    action?: React.ReactNode;
    /** Shows a close button that calls this. */
    onClose?: (event: React.MouseEvent<HTMLButtonElement>) => void;
    /** Accessible name of the close button, already translated; default "Close". */
    closeText?: string;
    /** The message; an `AlertTitle` may come first. */
    children?: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const Alert = React.forwardRef<HTMLDivElement, AlertProps>(function Alert(props, ref) {
    const {
        severity = "success",
        variant = "standard",
        icon,
        action,
        onClose,
        closeText = "Close",
        role,
        className,
        children,
        ...divProps
    } = props;
    const urgent = severity === "error" || severity === "warning";
    const shownIcon = icon === false ? null : icon ?? <Icon name={DEFAULT_ICONS[severity]} size="md" />;
    const shownAction = action ?? (onClose !== undefined
        ? <IconButton size="small" color="inherit" aria-label={closeText} title={closeText} onClick={onClose}><Icon name="close" size="md" /></IconButton>
        : null);

    return (
        <div
            {...divProps}
            ref={ref}
            role={role ?? (urgent ? "alert" : "status")}
            className={cx(styles.root, className)}
            data-severity={severity}
            data-variant={variant}
        >
            {shownIcon !== null && <div className={styles.icon}>{shownIcon}</div>}
            <div className={styles.message}>{children}</div>
            {shownAction !== null && <div className={styles.action}>{shownAction}</div>}
        </div>
    );
});

Alert.displayName = "Alert";

export interface AlertTitleProps extends React.HTMLAttributes<HTMLDivElement> {
    /** The title, already translated. */
    children?: React.ReactNode;
    /** Class on the root element (layout only). */
    className?: string;
}

/** The bold first line of an Alert. */
export const AlertTitle = React.forwardRef<HTMLDivElement, AlertTitleProps>(function AlertTitle(props, ref) {
    const { className, ...divProps } = props;
    return <div {...divProps} ref={ref} className={cx(styles.title, className)} />;
});

AlertTitle.displayName = "AlertTitle";
