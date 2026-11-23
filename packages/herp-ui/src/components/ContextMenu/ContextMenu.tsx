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
 * (every herp-ui component does), so a ContextMenu can sit inside a Tooltip. `keepBrowserMenu` leaves
 * a right-click to the browser (selected text, a link or an input). A context menu adds a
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
    /**
     * Leaves this right-click to the browser's own menu, e.g. while text is selected (to copy it) or
     * on a link or an input inside the area.
     */
    keepBrowserMenu?: (event: React.MouseEvent<HTMLDivElement>) => boolean;
}

/** The keyboard's ways to ask for a context menu: the context-menu key and Shift+F10. */
function isContextMenuKey(event: React.KeyboardEvent): boolean {
    return event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
}

export const ContextMenu = React.forwardRef<HTMLDivElement, ContextMenuProps>(function ContextMenu(props, ref) {
    const { children, menu, menuLabel, disabled = false, onOpenChange, menuClassName, keepBrowserMenu, onKeyDown, onContextMenu, ...triggerProps } = props;

    // From the keyboard there is no pointer: open below the element, at its start, as if it was
    // right-clicked there (Base UI places the menu at the event's point).
    const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        onKeyDown?.(event);
        if (disabled || event.defaultPrevented || !isContextMenuKey(event)) return;
        event.preventDefault();
        // Below the focused element (the area itself, or the entry inside an area without a box).
        const focused = event.target instanceof Element ? event.target : event.currentTarget;
        const rect = focused.getBoundingClientRect();
        focused.dispatchEvent(new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: rect.left,
            clientY: rect.bottom,
        }));
    };

    // A right-click the caller leaves to the browser: Base UI does not open, and its document
    // listener, which cancels every right-click inside the trigger, does not see this one.
    const handleContextMenu = (event: React.MouseEvent<HTMLDivElement> & { preventBaseUIHandler?: () => void }) => {
        onContextMenu?.(event);
        if (!keepBrowserMenu?.(event)) return;
        event.preventBaseUIHandler?.();
        event.nativeEvent.stopPropagation();
    };

    return (
        <BaseContextMenu.Root disabled={disabled} onOpenChange={(open: boolean) => onOpenChange?.(open)}>
            <BaseContextMenu.Trigger {...triggerProps} ref={ref} render={children} onKeyDown={handleKeyDown} onContextMenu={handleContextMenu} />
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
