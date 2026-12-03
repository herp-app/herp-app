import * as React from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { cx } from "../../utils/cx";
import styles from "./List.module.css";

/**
 * @file herp-ui List family, the counterpart of MUI's List, ListItem, ListItemButton, ListItemIcon,
 * ListItemText and ListSubheader with the same structure and prop names. ListItemButton is the
 * interactive row: a Base UI Button, or a native `<a>` with `href`; `selected` uses the kit's one
 * "selected" look (tint of the accent, accent text, weight 500) and is round per corner rule A
 * (navigation is something you choose), inset from the list's edges. `variant="result"` is the row of
 * a result list (search hits): full width, square, compact, and its chosen row is only tinted.
 * `element="div"` renders the row as a `<div>` with button behaviour (Base UI `nativeButton={false}`),
 * for rows that hold links or buttons of their own. A ListItem with `divider` draws a line below its
 * row. ListItemIcon and ListItemText also go inside a MenuItem, as in MUI.
 */

export interface ListProps extends React.HTMLAttributes<HTMLUListElement> {
    /** Tighter rows (32px instead of 40px). */
    dense?: boolean;
    /** No padding above and below the items. */
    disablePadding?: boolean;
    /** A heading above the items, usually a ListSubheader. */
    subheader?: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const List = React.forwardRef<HTMLUListElement, ListProps>(function List(props, ref) {
    const { dense = false, disablePadding = false, subheader, className, children, ...listProps } = props;
    return (
        <ul
            {...listProps}
            ref={ref}
            className={cx(styles.list, className)}
            data-dense={dense ? "" : undefined}
            data-disable-padding={disablePadding ? "" : undefined}
        >
            {subheader}
            {children}
        </ul>
    );
});
List.displayName = "List";

export interface ListItemProps extends React.LiHTMLAttributes<HTMLLIElement> {
    /** Content after the main content, e.g. an IconButton. */
    secondaryAction?: React.ReactNode;
    /** A line below the row (none below the list's last row). */
    divider?: boolean;
    className?: string;
}

/** A non-interactive row; for a clickable row put a ListItemButton inside (or use it alone). */
export const ListItem = React.forwardRef<HTMLLIElement, ListItemProps>(function ListItem(props, ref) {
    const { secondaryAction, divider = false, className, children, ...itemProps } = props;
    return (
        <li {...itemProps} ref={ref} className={cx(styles.item, className)} data-divider={divider ? "" : undefined}>
            {children}
            {secondaryAction !== undefined && <span className={styles.secondaryAction}>{secondaryAction}</span>}
        </li>
    );
});
ListItem.displayName = "ListItem";

export interface ListItemButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "color"> {
    /** The current entry: tint, accent text, weight 500 (`result`: the tint only); sets `aria-current` on links. */
    selected?: boolean;
    /**
     * `default`: the inset, round row of a menu or navigation. `result`: the full-width, square, compact
     * row of a result list; its parts stretch to the full row height, the text is centred, and its
     * chosen row is only tinted.
     */
    variant?: "default" | "result";
    /**
     * The element of a button row. `div` keeps the button behaviour (focus, click, Enter, Space) on a
     * `<div>`, so the row may hold links or buttons of its own. Ignored with `href`.
     */
    element?: "button" | "div";
    /** Renders a native link instead of a button. */
    href?: string;
    /** Link target; `_blank` adds `rel="noopener noreferrer"`. */
    target?: React.AnchorHTMLAttributes<HTMLAnchorElement>["target"];
    className?: string;
}

/** The clickable row of a List: a button (or a `<div>` acting as one), or a link with `href`. */
export const ListItemButton = React.forwardRef<HTMLElement, ListItemButtonProps>(function ListItemButton(props, ref) {
    const {
        selected = false,
        variant = "default",
        element = "button",
        href,
        target,
        disabled = false,
        type = "button",
        className,
        children,
        ...buttonProps
    } = props;
    const look = {
        className: cx(styles.button, className),
        "data-selected": selected ? "" : undefined,
        "data-variant": variant === "default" ? undefined : variant,
    };

    if (href !== undefined) {
        return (
            <a
                {...(buttonProps as React.AnchorHTMLAttributes<HTMLAnchorElement>)}
                {...look}
                ref={ref as React.Ref<HTMLAnchorElement>}
                href={disabled ? undefined : href}
                target={target}
                rel={target === "_blank" ? "noopener noreferrer" : undefined}
                aria-current={selected ? "page" : undefined}
                aria-disabled={disabled || undefined}
                data-disabled={disabled ? "" : undefined}
            >
                {children}
            </a>
        );
    }

    if (element === "div") {
        return (
            <BaseButton
                {...buttonProps}
                {...look}
                ref={ref}
                render={<div />}
                nativeButton={false}
                disabled={disabled}
            >
                {children}
            </BaseButton>
        );
    }

    return (
        <BaseButton
            {...buttonProps}
            {...look}
            ref={ref as React.Ref<HTMLButtonElement>}
            type={type}
            disabled={disabled}
        >
            {children}
        </BaseButton>
    );
});
ListItemButton.displayName = "ListItemButton";

export interface ListItemIconProps extends React.HTMLAttributes<HTMLSpanElement> {
    className?: string;
}

/** The leading icon of a row, in the muted colour (the accent colour when its row is selected). */
export const ListItemIcon = React.forwardRef<HTMLSpanElement, ListItemIconProps>(function ListItemIcon(props, ref) {
    const { className, ...spanProps } = props;
    return <span {...spanProps} ref={ref} className={cx(styles.icon, className)} />;
});
ListItemIcon.displayName = "ListItemIcon";

export interface ListItemTextProps extends React.HTMLAttributes<HTMLSpanElement> {
    /** Main line (body); defaults to the children. */
    primary?: React.ReactNode;
    /** Second line (caption, muted). */
    secondary?: React.ReactNode;
    className?: string;
}

/** One or two lines of text in a row; long text is cut off with an ellipsis. */
export const ListItemText = React.forwardRef<HTMLSpanElement, ListItemTextProps>(function ListItemText(props, ref) {
    const { primary, secondary, className, children, ...spanProps } = props;
    const main = primary ?? children;
    return (
        <span {...spanProps} ref={ref} className={cx(styles.text, className)}>
            <span className={styles.primary}>{main}</span>
            {secondary !== undefined && secondary !== null && <span className={styles.secondary}>{secondary}</span>}
        </span>
    );
});
ListItemText.displayName = "ListItemText";

export interface ListSubheaderProps extends React.LiHTMLAttributes<HTMLLIElement> {
    className?: string;
}

/** A group heading inside a List, in the label style. */
export const ListSubheader = React.forwardRef<HTMLLIElement, ListSubheaderProps>(function ListSubheader(props, ref) {
    const { className, ...itemProps } = props;
    return <li {...itemProps} ref={ref} className={cx(styles.subheader, className)} role="presentation" />;
});
ListSubheader.displayName = "ListSubheader";
