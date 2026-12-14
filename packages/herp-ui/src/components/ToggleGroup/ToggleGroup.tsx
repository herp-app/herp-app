import * as React from "react";
import { Toggle as BaseToggle } from "@base-ui/react/toggle";
import { ToggleGroup as BaseToggleGroup } from "@base-ui/react/toggle-group";
import { cx } from "../../utils/cx";
import { Icon } from "../Icon/Icon";
import segmentedStyles from "../Segmented/Segmented.module.css";
import { Tooltip } from "../Tooltip/Tooltip";
import styles from "./ToggleGroup.module.css";

/**
 * @file herp-ui ToggleGroup: a single choice of a few options as segments in one bordered strip,
 * standing free in a toolbar (e.g. the calendar's "Month | Week | Day" switch). It is the counterpart
 * of MUI's exclusive ToggleButtonGroup, built on Base UI ToggleGroup and Toggle: each segment is a
 * toggle button (`aria-pressed`), arrow keys move between the segments. One option is always chosen:
 * a press on the chosen segment keeps it. An option may bring a tooltip (e.g. the description of a
 * block variant); its label stays the segment's name. The look is shared with MenuSegmentedItem
 * (Segmented.module.css).
 */

/** One choice of a ToggleGroup. */
export interface ToggleGroupOption<V extends string> {
    /** The value reported when this segment is chosen. */
    value: V;
    /** Name of the choice, already translated. With `iconOnly` it is the accessible name and tooltip. */
    label: string;
    /** Material Icons ligature in snake_case, shown before the label, e.g. `calendar_view_month`. */
    icon?: string;
    /**
     * A longer explanation shown as the segment's tooltip, already translated. The label stays the
     * segment's name. With `iconOnly` it replaces the label as the tooltip text.
     */
    tooltip?: string;
}

export interface ToggleGroupProps<V extends string>
    extends Omit<React.HTMLAttributes<HTMLDivElement>, "children" | "defaultValue" | "onChange" | "aria-label"> {
    /** The choices, shown as segments in this order. */
    options: ReadonlyArray<ToggleGroupOption<V>>;
    /** The current choice. */
    value: V;
    /** Called with the chosen value when another segment is pressed (click, Enter or Space). */
    onValueChange: (value: V) => void;
    /** `medium` (default) or `small`; the heights come from the control height tokens. */
    size?: "medium" | "small";
    /** Shows only the icons; each label then names its segment and shows as its tooltip. */
    iconOnly?: boolean;
    /** Greys the group out and ignores presses. */
    disabled?: boolean;
    /** Accessible name of the group, already translated, e.g. "Calendar view". */
    "aria-label"?: string;
    /** Class on the root, for layout only; the root has no outer margin. */
    className?: string;
}

function ToggleGroupInner<V extends string>(props: ToggleGroupProps<V>, ref: React.ForwardedRef<HTMLDivElement>) {
    const {
        options,
        value,
        onValueChange,
        size = "medium",
        iconOnly = false,
        disabled = false,
        className,
        ...rootProps
    } = props;

    // Base UI keeps the pressed values as an array; a single choice is an array of one.
    const groupValue = React.useMemo(() => [value], [value]);

    return (
        <BaseToggleGroup<V>
            {...rootProps}
            ref={ref}
            className={cx(segmentedStyles.strip, styles.root, className)}
            value={groupValue}
            onValueChange={(next: V[]) => {
                // A press on the chosen segment would leave none chosen: ignore it, so the value stays.
                const chosen = next[0];
                if (chosen !== undefined && chosen !== value) onValueChange(chosen);
            }}
            disabled={disabled}
            data-size={size}
            data-icon-only={iconOnly ? "" : undefined}
        >
            {options.map((option) => {
                const segment = (
                    <BaseToggle<V>
                        key={option.value}
                        value={option.value}
                        className={cx(segmentedStyles.segment, styles.segment)}
                        // Named by the label when it is hidden, or when a tooltip would name it otherwise.
                        aria-label={iconOnly || option.tooltip ? option.label : undefined}
                    >
                        {option.icon && <Icon name={option.icon} size="md" />}
                        {!iconOnly && <span className={styles.label}>{option.label}</span>}
                    </BaseToggle>
                );
                const tooltip = option.tooltip ?? (iconOnly ? option.label : undefined);
                return tooltip
                    ? <Tooltip key={option.value} title={tooltip}>{segment}</Tooltip>
                    : segment;
            })}
        </BaseToggleGroup>
    );
}

/**
 * A single choice of a few options as segments in one strip, for toolbars. Exactly one segment is
 * pressed; arrow keys move between them (Base UI ToggleGroup / Toggle).
 */
export const ToggleGroup = React.forwardRef(ToggleGroupInner) as (<V extends string>(
    props: ToggleGroupProps<V> & { ref?: React.Ref<HTMLDivElement> },
) => React.ReactElement) & { displayName?: string };

ToggleGroup.displayName = "ToggleGroup";
