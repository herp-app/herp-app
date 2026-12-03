import * as React from "react";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { cx } from "../../utils/cx";
import { Icon } from "../Icon/Icon";
import { IconButton } from "../IconButton/IconButton";
import styles from "./Dialog.module.css";

/**
 * @file herp-ui Dialog: a modal window over a dimmed page, on Base UI Dialog (focus trap, scroll lock,
 * Escape, outside press, `aria-labelledby` / `aria-describedby` from its title and text). The
 * counterpart of MUI's Dialog with the same props (`open`, `onClose(event, reason)`, `maxWidth`,
 * `fullWidth`, `fullScreen`, `disableEscapeKeyDown`) and parts (`DialogTitle`, `DialogContent` with
 * `dividers`, `DialogContentText`, `DialogActions`). With `onClose` the title carries a close button
 * (×) on the right (designer, 2026-11-17; MUI has none); `closeButton={false}` drops it.
 * `role="alertdialog"` builds it on Base UI AlertDialog: a question that needs an answer, so neither
 * a press outside nor a close button closes it — only its own buttons. `initialFocus` names the
 * element that gets the focus on open, `onOpenChangeComplete` reports the end of opening and
 * closing (MUI's `onEntered` / `onExited`). `keepMounted` (as in MUI) keeps the closed content
 * mounted and hidden, so what runs inside goes on and keeps its state. The dialog
 * is controlled: it closes only when the consumer sets `open` to false. The content scrolls inside
 * the dialog, title and actions stay in view.
 */

export type DialogCloseReason = "backdropClick" | "escapeKeyDown" | "closeButton";

/** What DialogTitle needs for its close button. */
interface DialogCloseContextValue {
    onClose: (event: Event) => void;
    closeText: string;
}

const DialogCloseContext = React.createContext<DialogCloseContextValue | null>(null);

export interface DialogProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "role"> {
    /** Whether the dialog is open. */
    open: boolean;
    /** Called when the user asks to close it: a press outside (`backdropClick`), Escape (`escapeKeyDown`)
     *  or the close button in the title (`closeButton`). */
    onClose?: (event: Event, reason: DialogCloseReason) => void;
    /** Widest the dialog grows (`xs` 444px … `xl` 1536px), `false` for no limit; default `sm` (600px). */
    maxWidth?: "xs" | "sm" | "md" | "lg" | "xl" | false;
    /** Takes the full `maxWidth` instead of fitting its content. */
    fullWidth?: boolean;
    /** Fills the window, without corners. */
    fullScreen?: boolean;
    /** Shows the close button (×) in the title; default true. Never shown for `alertdialog` or without `onClose`. */
    closeButton?: boolean;
    /** Accessible name and tooltip of the close button, already translated; default "Close". */
    closeText?: string;
    /** Escape does not close it. */
    disableEscapeKeyDown?: boolean;
    /** The element that gets the focus when the dialog opens; default the first tabbable element
     *  inside (the dialog itself when opened by touch). Like MUI's `autoFocus` on a field. */
    initialFocus?: React.RefObject<HTMLElement | null>;
    /** Called once opening (`true`) or closing (`false`) has finished, after the animation;
     *  MUI's `TransitionProps.onEntered` / `onExited`. */
    onOpenChangeComplete?: (open: boolean) => void;
    /** Keeps the content mounted, hidden, while the dialog is closed: its state stays and what runs
     *  inside goes on. Without it (default) closing unmounts the content. */
    keepMounted?: boolean;
    /** `dialog` (default) or `alertdialog`: a question that must be answered; a press outside does not close it. */
    role?: "dialog" | "alertdialog";
    /** The parts: DialogTitle, DialogContent, DialogActions. */
    children?: React.ReactNode;
    /** Class on the dialog window (layout only). */
    className?: string;
}

export const Dialog = React.forwardRef<HTMLDivElement, DialogProps>(function Dialog(props, ref) {
    const {
        open,
        onClose,
        maxWidth = "sm",
        fullWidth = false,
        fullScreen = false,
        disableEscapeKeyDown = false,
        initialFocus,
        onOpenChangeComplete,
        keepMounted = false,
        closeButton = true,
        closeText = "Close",
        role = "dialog",
        className,
        children,
        ...popupProps
    } = props;

    const handleOpenChange = (next: boolean, details: { reason: string; event: Event }) => {
        if (next) {
            return;
        }
        if (details.reason === "escape-key" && !disableEscapeKeyDown) {
            onClose?.(details.event, "escapeKeyDown");
        } else if (details.reason === "outside-press") {
            onClose?.(details.event, "backdropClick");
        }
    };

    const close = React.useMemo<DialogCloseContextValue | null>(
        () => (closeButton && role === "dialog" && onClose !== undefined
            ? { onClose: (event: Event) => onClose(event, "closeButton"), closeText }
            : null),
        [closeButton, role, onClose, closeText],
    );

    // The parts below are shared: AlertDialog reuses Dialog's portal, backdrop, viewport and popup.
    const content = (
        <BaseDialog.Portal keepMounted={keepMounted}>
            <BaseDialog.Backdrop className={styles.backdrop} />
            <BaseDialog.Viewport className={styles.viewport} data-full-screen={fullScreen ? "" : undefined}>
                <BaseDialog.Popup
                    {...popupProps}
                    ref={ref}
                    initialFocus={initialFocus}
                    className={cx(styles.popup, className)}
                    data-max-width={maxWidth === false ? "none" : maxWidth}
                    data-full-width={fullWidth ? "" : undefined}
                    data-full-screen={fullScreen ? "" : undefined}
                >
                    <DialogCloseContext.Provider value={close}>{children}</DialogCloseContext.Provider>
                </BaseDialog.Popup>
            </BaseDialog.Viewport>
        </BaseDialog.Portal>
    );

    return role === "alertdialog"
        ? <AlertDialog.Root open={open} onOpenChange={handleOpenChange} onOpenChangeComplete={onOpenChangeComplete}>{content}</AlertDialog.Root>
        : <BaseDialog.Root open={open} onOpenChange={handleOpenChange} onOpenChangeComplete={onOpenChangeComplete}>{content}</BaseDialog.Root>;
});

Dialog.displayName = "Dialog";

export interface DialogTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {
    /** The title, already translated; it names the dialog. */
    children?: React.ReactNode;
    /** Class on the title (layout only). */
    className?: string;
}

/** The dialog's heading (an h2); it names the dialog for screen readers. When the dialog may be
 *  closed it sits in a row with the close button, outside the heading so the name stays the title. */
export const DialogTitle = React.forwardRef<HTMLHeadingElement, DialogTitleProps>(function DialogTitle(props, ref) {
    const { className, ...headingProps } = props;
    const close = React.useContext(DialogCloseContext);
    const title = <BaseDialog.Title {...headingProps} ref={ref} className={cx(styles.title, className)} />;
    if (close === null) {
        return title;
    }
    return (
        <div className={styles.titleRow}>
            {title}
            <IconButton
                className={styles.close}
                aria-label={close.closeText}
                title={close.closeText}
                onClick={(event) => close.onClose(event.nativeEvent)}
            >
                <Icon name="close" size="md" />
            </IconButton>
        </div>
    );
});

DialogTitle.displayName = "DialogTitle";

export interface DialogContentProps extends React.HTMLAttributes<HTMLDivElement> {
    /** Lines above and below the content, for long content that scrolls. */
    dividers?: boolean;
    /** The content. */
    children?: React.ReactNode;
    /** Class on the content (layout only). */
    className?: string;
}

/** The dialog's body; it scrolls when the dialog is taller than the window. */
export const DialogContent = React.forwardRef<HTMLDivElement, DialogContentProps>(function DialogContent(props, ref) {
    const { dividers = false, className, ...divProps } = props;
    return <div {...divProps} ref={ref} className={cx(styles.content, className)} data-dividers={dividers ? "" : undefined} />;
});

DialogContent.displayName = "DialogContent";

export interface DialogContentTextProps extends React.HTMLAttributes<HTMLParagraphElement> {
    /** The text, already translated; it describes the dialog for screen readers. */
    children?: React.ReactNode;
    /** Class on the text (layout only). */
    className?: string;
}

/** The dialog's explaining text (a muted paragraph); it describes the dialog for screen readers. */
export const DialogContentText = React.forwardRef<HTMLParagraphElement, DialogContentTextProps>(function DialogContentText(props, ref) {
    const { className, ...paragraphProps } = props;
    return <BaseDialog.Description {...paragraphProps} ref={ref} className={cx(styles.text, className)} />;
});

DialogContentText.displayName = "DialogContentText";

export interface DialogActionsProps extends React.HTMLAttributes<HTMLDivElement> {
    /** The buttons, the main one last. */
    children?: React.ReactNode;
    /** Class on the row (layout only). */
    className?: string;
}

/** The row of buttons at the bottom right of a dialog. */
export const DialogActions = React.forwardRef<HTMLDivElement, DialogActionsProps>(function DialogActions(props, ref) {
    const { className, ...divProps } = props;
    return <div {...divProps} ref={ref} className={cx(styles.actions, className)} />;
});

DialogActions.displayName = "DialogActions";
