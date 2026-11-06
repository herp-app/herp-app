import * as React from "react";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { cx } from "../../utils/cx";
import type { TooltipPlacement } from "../Tooltip/Tooltip";
import styles from "./Menu.module.css";

/**
 * @file herp-ui Menu and MenuItem: a list of actions in a popup, on Base UI Menu, the counterpart of
 * MUI's Menu with its controlled shape: `open`, `anchorEl` (the element it opens at) and `onClose`.
 * Base UI brings keyboard navigation, typeahead, focus return and closing on outside press or
 * Escape. MenuItem takes `onClick`, `disabled`, `selected` and `href` (a link item); put
 * ListItemIcon / ListItemText inside for icon rows, as in MUI. Items are actions, so their corners
 * are the 4px of buttons; `selected` uses the kit's selected look.
 */

export interface MenuProps {
    /** Whether the menu is open. */
    open: boolean;
    /** The element the menu opens at, usually the button that was clicked. */
    anchorEl: Element | null;
    /** Called when the menu wants to close (item chosen, outside press, Escape). */
    onClose: () => void;
    /** Where the menu opens relative to `anchorEl`; default `bottom-start`. It flips when there is no room. */
    placement?: TooltipPlacement;
    /** Accessible name of the menu, already translated. */
    "aria-label"?: string;
    /** MenuItems, Dividers and ListSubheaders. */
    children: React.ReactNode;
    /** Class on the popup (e.g. a width); the popup has no outer margin. */
    className?: string;
}

function toSideAndAlign(placement: TooltipPlacement): { side: "top" | "bottom" | "left" | "right"; align: "start" | "center" | "end" } {
    const [side, align] = placement.split("-") as ["top" | "bottom" | "left" | "right", "start" | "end" | undefined];
    return { side, align: align ?? "center" };
}

export function Menu(props: MenuProps) {
    const { open, anchorEl, onClose, placement = "bottom-start", "aria-label": ariaLabel, children, className } = props;
    const { side, align } = toSideAndAlign(placement);

    return (
        <BaseMenu.Root
            open={open}
            onOpenChange={(next: boolean) => {
                if (!next) onClose();
            }}
        >
            <BaseMenu.Portal>
                <BaseMenu.Positioner anchor={anchorEl} side={side} align={align} sideOffset={4} className={styles.positioner}>
                    <BaseMenu.Popup className={cx(styles.popup, className)} aria-label={ariaLabel}>
                        {children}
                    </BaseMenu.Popup>
                </BaseMenu.Positioner>
            </BaseMenu.Portal>
        </BaseMenu.Root>
    );
}

Menu.displayName = "Menu";

export interface MenuItemProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "onClick"> {
    /** Called when the item is chosen (click, Enter or Space). */
    onClick?: (event: React.MouseEvent<HTMLElement>) => void;
    /** Greys the item out and skips it in keyboard navigation. */
    disabled?: boolean;
    /** The current choice: tint, accent text, weight 500. */
    selected?: boolean;
    /** Makes the item a link. */
    href?: string;
    /** Keep the menu open after this item is chosen; default false. */
    keepOpen?: boolean;
    /** Text for typeahead when the content is not plain text. */
    label?: string;
    className?: string;
}

export const MenuItem = React.forwardRef<HTMLDivElement, MenuItemProps>(function MenuItem(props, ref) {
    const { onClick, disabled = false, selected = false, href, keepOpen = false, label, className, children, ...itemProps } = props;
    const look = {
        className: cx(styles.item, className),
        "data-selected": selected ? "" : undefined,
    };

    if (href !== undefined) {
        return (
            <BaseMenu.LinkItem
                {...(itemProps as React.HTMLAttributes<HTMLAnchorElement>)}
                {...look}
                ref={ref as React.Ref<HTMLAnchorElement>}
                href={href}
                label={label}
                onClick={onClick as React.MouseEventHandler<HTMLAnchorElement> | undefined}
                aria-current={selected ? "page" : undefined}
            >
                {children}
            </BaseMenu.LinkItem>
        );
    }

    return (
        <BaseMenu.Item
            {...itemProps}
            {...look}
            ref={ref}
            label={label}
            disabled={disabled}
            closeOnClick={!keepOpen}
            onClick={onClick}
        >
            {children}
        </BaseMenu.Item>
    );
});

MenuItem.displayName = "MenuItem";
