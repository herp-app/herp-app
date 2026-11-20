import * as React from "react";
import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";
import { cx } from "../../utils/cx";
import menuStyles from "../Menu/Menu.module.css";

/**
 * @file herp-ui ContextMenu (handover 10.12): a menu for any element, on Base UI ContextMenu. It opens
 * on a right-click and on a long press (touch) at the pointer, and from the keyboard (the context-menu
 * key or Shift+F10 on the focused element) below the element; it closes on Escape, an outside press
 * or a chosen item, and the arrow keys move through the items as in Menu. The items are the Menu's
 * own (MenuItem, MenuGroup, MenuSwitchItem, Divider), the popup looks like the Menu's. The child is
 * the area that opens it: one element that accepts a ref and spreads its props onto a DOM element
 * (every herp-ui component does), so a ContextMenu can sit inside a Tooltip. A context menu adds a
 * shortcut; its actions must also be reachable another way (Base UI's usage guideline).
 */

export interface ContextMenuProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
    /** The area that opens the menu: one element that accepts a ref. */
    children: React.ReactElement;
    /** The menu's items: MenuItems, MenuGroups, Dividers. */
    menu: React.ReactNode;
    /** Accessible name of the menu, already translated (the child keeps its own name). */
    menuLabel?: string;
    /** The child keeps its own right-click (the browser's menu) and no menu opens. */
    disabled?: boolean;
    /** Called when the menu opens or closes, e.g. to hide a tooltip on the child meanwhile. */
    onOpenChange?: (open: boolean) => void;
    /** Class on the popup (e.g. a width); the popup has no outer margin. */
    menuClassName?: string;
}

/** The keyboard's ways to ask for a context menu: the context-menu key and Shift+F10. */
function isContextMenuKey(event: React.KeyboardEvent): boolean {
    return event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
}

export const ContextMenu = React.forwardRef<HTMLDivElement, ContextMenuProps>(function ContextMenu(props, ref) {
    const { children, menu, menuLabel, disabled = false, onOpenChange, menuClassName, onKeyDown, ...triggerProps } = props;

    // From the keyboard there is no pointer: open below the element, at its start, as if it was
    // right-clicked there (Base UI places the menu at the event's point).
    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        onKeyDown?.(event);
        if (disabled || event.defaultPrevented || !isContextMenuKey(event)) return;
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.dispatchEvent(new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: rect.left,
            clientY: rect.bottom,
        }));
    };

    return (
        <BaseContextMenu.Root disabled={disabled} onOpenChange={(open: boolean) => onOpenChange?.(open)}>
            <BaseContextMenu.Trigger {...triggerProps} ref={ref} render={children} onKeyDown={handleKeyDown} />
            <BaseContextMenu.Portal>
                <BaseContextMenu.Positioner className={menuStyles.positioner}>
                    <BaseContextMenu.Popup className={cx(menuStyles.popup, menuClassName)} aria-label={menuLabel}>
                        {menu}
                    </BaseContextMenu.Popup>
                </BaseContextMenu.Positioner>
            </BaseContextMenu.Portal>
        </BaseContextMenu.Root>
    );
});

ContextMenu.displayName = "ContextMenu";
