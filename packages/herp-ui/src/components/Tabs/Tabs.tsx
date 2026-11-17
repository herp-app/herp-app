import * as React from "react";
import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { cx } from "../../utils/cx";
import styles from "./Tabs.module.css";

/**
 * @file herp-ui Tabs on Base UI Tabs (arrow keys, Home / End, `tablist` / `tab` / `tabpanel` roles and
 * their links). Two ways to use it, both after MUI:
 * - `Tabs` + `Tab` (MUI core): the bar alone, with `value` and `onChange(event, value)`; the consumer
 *   shows the content of the active tab itself.
 * - `TabContext` + `TabList` + `Tab` + `TabPanel` (MUI lab): bar and panels linked, so a screen reader
 *   knows which panel belongs to which tab.
 * The bar has a divider below and a 2px primary line under the active tab that slides to the next.
 * `variant="scrollable"` lets a long bar scroll sideways, `fullWidth` shares the width evenly; a tab
 * shows a label, an icon before it (or above it, `iconPosition="top"`), or only an icon (then it needs
 * an `aria-label`). `orientation="vertical"` stacks the tabs with the line on their right.
 */

export type TabValue = string | number;

export interface TabContextProps {
    /** The active tab's value. */
    value: TabValue;
    /** Called when the user picks another tab. */
    onChange?: (event: Event, value: TabValue) => void;
    /** `horizontal` (default) or `vertical`. */
    orientation?: "horizontal" | "vertical";
    /** The TabList and the TabPanels, with anything around them. */
    children?: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

/** Holds the active tab for a TabList and its TabPanels. */
export function TabContext(props: TabContextProps) {
    const { value, onChange, orientation = "horizontal", children, className } = props;
    return (
        <BaseTabs.Root
            value={value}
            orientation={orientation}
            className={cx(styles.root, className)}
            onValueChange={(next: TabValue, details: { reason: string; event: Event }) => {
                // Only a user's choice; Base UI also proposes a value when the active tab is missing or disabled.
                if (details.reason === "none") {
                    onChange?.(details.event, next);
                }
            }}
        >
            {children}
        </BaseTabs.Root>
    );
}

export interface TabListProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
    /** `standard` (default), `scrollable` (a long bar scrolls sideways) or `fullWidth` (tabs share the width). */
    variant?: "standard" | "scrollable" | "fullWidth";
    /** The Tab elements. */
    children?: React.ReactNode;
    /** Class on the bar (layout only). */
    className?: string;
}

/** The bar of a TabContext. Name it with `aria-label` when the page has no heading for it. */
export const TabList = React.forwardRef<HTMLDivElement, TabListProps>(function TabList(props, ref) {
    const { variant = "standard", children, className, ...listProps } = props;
    return (
        <BaseTabs.List {...listProps} ref={ref} className={cx(styles.list, className)} data-variant={variant}>
            {children}
            <BaseTabs.Indicator className={styles.indicator} />
        </BaseTabs.List>
    );
});

TabList.displayName = "TabList";

export interface TabsProps extends Omit<TabListProps, "onChange"> {
    /** The active tab's value. */
    value: TabValue;
    /** Called when the user picks another tab. */
    onChange?: (event: Event, value: TabValue) => void;
    /** `horizontal` (default) or `vertical`. */
    orientation?: "horizontal" | "vertical";
}

/** The tab bar alone (MUI's Tabs): the consumer shows the active tab's content. */
export const Tabs = React.forwardRef<HTMLDivElement, TabsProps>(function Tabs(props, ref) {
    const { value, onChange, orientation, className, ...listProps } = props;
    return (
        <TabContext value={value} onChange={onChange} orientation={orientation} className={className}>
            <TabList {...listProps} ref={ref} />
        </TabContext>
    );
});

Tabs.displayName = "Tabs";

export interface TabProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value"> {
    /** The tab's value, matched against the bar's `value`. */
    value: TabValue;
    /** The tab's text, already translated. */
    label?: React.ReactNode;
    /** An Icon before the label, or alone (then set `aria-label`). */
    icon?: React.ReactNode;
    /** `start` (default, before the label) or `top` (above it). */
    iconPosition?: "start" | "top";
    /** The tab cannot be picked. */
    disabled?: boolean;
    /** Class on the tab (layout only). */
    className?: string;
}

/** One tab of a Tabs or TabList bar. */
export const Tab = React.forwardRef<HTMLButtonElement, TabProps>(function Tab(props, ref) {
    const { value, label, icon, iconPosition = "start", disabled = false, className, children, ...buttonProps } = props;
    return (
        <BaseTabs.Tab
            {...buttonProps}
            ref={ref}
            value={value}
            disabled={disabled}
            className={cx(styles.tab, className)}
            data-icon-position={icon !== undefined && label !== undefined ? iconPosition : undefined}
        >
            {icon !== undefined && <span className={styles.icon}>{icon}</span>}
            {label !== undefined && <span className={styles.label}>{label}</span>}
            {children}
        </BaseTabs.Tab>
    );
});

Tab.displayName = "Tab";

export interface TabPanelProps extends React.HTMLAttributes<HTMLDivElement> {
    /** The value of the tab this panel belongs to. */
    value: TabValue;
    /** Keeps the panel in the page while hidden (e.g. to keep form state); default false. */
    keepMounted?: boolean;
    /** The panel's content. */
    children?: React.ReactNode;
    /** Class on the panel (layout only; no padding of its own). */
    className?: string;
}

/** The content of one tab inside a TabContext; shown while its tab is active. */
export const TabPanel = React.forwardRef<HTMLDivElement, TabPanelProps>(function TabPanel(props, ref) {
    const { value, keepMounted = false, className, ...divProps } = props;
    return <BaseTabs.Panel {...divProps} ref={ref} value={value} keepMounted={keepMounted} className={cx(styles.panel, className)} />;
});

TabPanel.displayName = "TabPanel";
