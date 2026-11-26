import * as React from "react";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { cx } from "../../utils/cx";
import { Icon } from "../Icon/Icon";
import { ListItemIcon } from "../List/List";
import segmentedStyles from "../Segmented/Segmented.module.css";
import { Tooltip, type TooltipPlacement } from "../Tooltip/Tooltip";
import styles from "./Menu.module.css";

/**
 * @file herp-ui Menu and MenuItem: a list of actions in a popup, on Base UI Menu, the counterpart of
 * MUI's Menu with its controlled shape: `open`, `anchorEl` (the element it opens at) and `onClose`.
 * Base UI brings keyboard navigation, typeahead, focus return and closing on outside press or
 * Escape. MenuItem takes `onClick`, `disabled`, `selected`, `href` (a link item) and `trailingAction`
 * (one or several icon actions at the row's end, each its own item, e.g. delete, or open in a new
 * tab and open in a split); put
 * ListItemIcon / ListItemText inside for icon rows, as in MUI. Items are actions, so their corners
 * are the 4px of buttons; `selected` uses the kit's selected look. MenuSwitchItem is an on / off
 * setting inside a menu (Base UI CheckboxItem, role menuitemcheckbox): the whole row toggles, a switch
 * track at its end shows the state, and the menu stays open (a departure from MUI, see PROTOCOL.md).
 * MenuSegmentedItem is a choice of a few options in one row (Base UI RadioGroup / RadioItem, role
 * menuitemradio): an optional icon and a label, then the options as icon segments; the menu stays
 * open (see PROTOCOL.md); its strip shares the look of ToggleGroup (Segmented.module.css). MenuGroup puts items under a small heading (Base UI Group / GroupLabel), the
 * counterpart of a ListSubheader in an MUI menu; the heading names the group.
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
    /**
     * A small icon action at the row's end, e.g. delete: its own menu item (arrow keys reach it after
     * this one), so no button sits inside the item. A list gives several, in their order.
     */
    trailingAction?: MenuTrailingAction | ReadonlyArray<MenuTrailingAction>;
    className?: string;
}

/** The icon action at the end of a MenuItem's row. */
export interface MenuTrailingAction {
    /** Material Icons ligature in snake_case, e.g. `delete_outline`. */
    icon: string;
    /** Accessible name and tooltip, already translated; name the item, e.g. "Delete filter «Open»". */
    label: string;
    /** Called when the action is chosen; the menu then closes unless `keepOpen`. */
    onClick: (event: React.MouseEvent<HTMLElement>) => void;
    /** Keep the menu open after the action; default false. */
    keepOpen?: boolean;
}

export const MenuItem = React.forwardRef<HTMLDivElement, MenuItemProps>(function MenuItem(props, ref) {
    const { onClick, disabled = false, selected = false, href, keepOpen = false, label, trailingAction, className, children, ...itemProps } = props;
    const trailingActions: ReadonlyArray<MenuTrailingAction> = trailingAction === undefined
        ? []
        : "icon" in trailingAction ? [trailingAction] : trailingAction;
    const look = {
        className: cx(styles.item, trailingActions.length > 0 && styles.itemInRow, className),
        "data-selected": selected ? "" : undefined,
    };

    const item = href !== undefined
        ? (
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
        )
        : (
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

    if (trailingActions.length === 0) return item;

    return (
        <div className={styles.itemRow}>
            {item}
            {trailingActions.map((action) => (
                <Tooltip key={action.label} title={action.label}>
                    <BaseMenu.Item
                        className={cx(styles.item, styles.trailingAction)}
                        aria-label={action.label}
                        label={action.label}
                        disabled={disabled}
                        closeOnClick={!action.keepOpen}
                        onClick={action.onClick}
                    >
                        <Icon name={action.icon} size="md" />
                    </BaseMenu.Item>
                </Tooltip>
            ))}
        </div>
    );
});

MenuItem.displayName = "MenuItem";

export interface MenuSwitchItemProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
    /** Whether the setting is on. */
    checked: boolean;
    /** Called with the new state when the row is chosen (click, Enter or Space). */
    onCheckedChange: (checked: boolean) => void;
    /** Greys the item out and skips it in keyboard navigation. */
    disabled?: boolean;
    /** Text for typeahead when the content is not plain text. */
    label?: string;
    className?: string;
}

export const MenuSwitchItem = React.forwardRef<HTMLDivElement, MenuSwitchItemProps>(function MenuSwitchItem(props, ref) {
    const { checked, onCheckedChange, disabled = false, label, className, children, ...itemProps } = props;
    return (
        <BaseMenu.CheckboxItem
            {...itemProps}
            ref={ref}
            className={cx(styles.item, className)}
            checked={checked}
            onCheckedChange={(next: boolean) => onCheckedChange(next)}
            disabled={disabled}
            label={label}
        >
            {children}
            {/* The state as a switch track; the row carries the role and the checked state. */}
            <span className={styles.switchTrack} data-checked={checked ? "" : undefined} aria-hidden="true">
                <span className={styles.switchThumb} data-checked={checked ? "" : undefined} />
            </span>
        </BaseMenu.CheckboxItem>
    );
});

MenuSwitchItem.displayName = "MenuSwitchItem";

export interface MenuGroupProps {
    /** The heading, already translated; it also names the group. */
    label: string;
    /** Material Icons ligature for a small icon before the heading. */
    icon?: string;
    /** The group's MenuItems. */
    children: React.ReactNode;
    className?: string;
}

/** Items under a small heading inside a Menu (role group, named by the heading). */
export const MenuGroup = React.forwardRef<HTMLDivElement, MenuGroupProps>(function MenuGroup(props, ref) {
    const { label, icon, children, className } = props;
    return (
        <BaseMenu.Group ref={ref} className={className}>
            <BaseMenu.GroupLabel className={styles.groupLabel}>
                {icon && <Icon name={icon} size="sm" />}
                {label}
            </BaseMenu.GroupLabel>
            {children}
        </BaseMenu.Group>
    );
});

MenuGroup.displayName = "MenuGroup";

/** One choice of a MenuSegmentedItem. */
export interface MenuSegmentedOption<V extends string> {
    /** The value reported when this segment is chosen. */
    value: V;
    /** Material Icons ligature in snake_case, e.g. `light_mode`. */
    icon: string;
    /** Name of the choice, already translated: the segment's accessible name, tooltip and typeahead text. */
    label: string;
}

export interface MenuSegmentedItemProps<V extends string> {
    /** The row's label, already translated, e.g. "Appearance"; it also names the group. */
    label: string;
    /** Material Icons ligature for the row's leading icon, so the label lines up with icon items. */
    icon?: string;
    /** The current choice. */
    value: V;
    /** Called with the chosen value (click, Enter or Space on a segment). */
    onValueChange: (value: V) => void;
    /** The choices, shown as icon segments in this order; two to four read best. */
    options: ReadonlyArray<MenuSegmentedOption<V>>;
    /** Greys the row out and skips its segments in keyboard navigation. */
    disabled?: boolean;
    className?: string;
}

function MenuSegmentedItemInner<V extends string>(props: MenuSegmentedItemProps<V>, ref: React.ForwardedRef<HTMLDivElement>) {
    const { label, icon, value, onValueChange, options, disabled = false, className } = props;
    const labelId = React.useId();
    return (
        <div ref={ref} className={cx(styles.segmentedRow, className)} data-disabled={disabled ? "" : undefined}>
            {icon && <ListItemIcon><Icon name={icon} size="md" /></ListItemIcon>}
            <span id={labelId} className={styles.segmentedLabel}>{label}</span>
            <BaseMenu.RadioGroup
                className={segmentedStyles.strip}
                aria-labelledby={labelId}
                value={value}
                onValueChange={(next: V) => onValueChange(next)}
                disabled={disabled}
            >
                {options.map((option) => (
                    <Tooltip key={option.value} title={option.label}>
                        <BaseMenu.RadioItem value={option.value} label={option.label} aria-label={option.label} className={cx(segmentedStyles.segment, styles.segment)}>
                            <Icon name={option.icon} size="md" />
                        </BaseMenu.RadioItem>
                    </Tooltip>
                ))}
            </BaseMenu.RadioGroup>
        </div>
    );
}

/**
 * A choice of a few options inside a menu, as one row: the label, then the options as icon segments
 * (Base UI Menu RadioGroup / RadioItem, role menuitemradio). The chosen segment is tinted, the menu
 * stays open, arrow keys move through the segments like through the other items.
 */
export const MenuSegmentedItem = React.forwardRef(MenuSegmentedItemInner) as (<V extends string>(
    props: MenuSegmentedItemProps<V> & { ref?: React.Ref<HTMLDivElement> },
) => React.ReactElement) & { displayName?: string };

MenuSegmentedItem.displayName = "MenuSegmentedItem";
