import * as React from "react";
import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import { cx } from "../../utils/cx";
import { Icon } from "../Icon/Icon";
import styles from "./Checkbox.module.css";

/**
 * @file herp-ui Checkbox on Base UI Checkbox, the counterpart of MUI's Checkbox plus
 * FormControlLabel, built like the Switch: `label` to the right inside an enclosing `<label>`, so a
 * click on the text ticks too; changes arrive as `onCheckedChange(checked)`. An 18px box with a 1px
 * control border and 4px corners in a 32px hit area; ticked or `indeterminate` it fills with the
 * readable blue and shows a check or a dash. `shape="round"` gives the look of a single choice
 * (a ring with a dot) while it stays a checkbox, for the views' single selection.
 */

export interface CheckboxProps {
    /** Controlled state; leave `undefined` for an uncontrolled checkbox. */
    checked?: boolean;
    /** Initial state of an uncontrolled checkbox. */
    defaultChecked?: boolean;
    /** Called with the new state on every tick. */
    onCheckedChange?: (checked: boolean) => void;
    /** Mixed state (some of a group ticked): a dash. */
    indeterminate?: boolean;
    /** `square` (default) or `round`: the look of a single choice. */
    shape?: "square" | "round";
    /** Text to the right, already translated; also the accessible name. */
    label?: React.ReactNode;
    /** Accessible name when there is no visible `label`. */
    "aria-label"?: string;
    disabled?: boolean;
    readOnly?: boolean;
    required?: boolean;
    /** Form field name of the hidden input. */
    name?: string;
    /** Id of the hidden input. */
    id?: string;
    /** Called on a click anywhere on the control or its label, e.g. to stop it reaching a clickable row. */
    onClick?: React.MouseEventHandler<HTMLLabelElement>;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const Checkbox = React.forwardRef<HTMLSpanElement, CheckboxProps>(function Checkbox(props, ref) {
    const {
        checked,
        defaultChecked,
        onCheckedChange,
        indeterminate = false,
        shape = "square",
        label,
        "aria-label": ariaLabel,
        disabled = false,
        readOnly = false,
        required = false,
        name,
        id,
        onClick,
        className,
    } = props;

    const hasLabel = label !== undefined && label !== null && label !== false && label !== "";

    return (
        <label className={cx(styles.root, className)} data-shape={shape} data-disabled={disabled ? "" : undefined} onClick={onClick}>
            <span className={styles.hitArea}>
                <BaseCheckbox.Root
                    ref={ref}
                    className={styles.box}
                    checked={checked}
                    defaultChecked={defaultChecked}
                    onCheckedChange={onCheckedChange ? (next: boolean) => onCheckedChange(next) : undefined}
                    indeterminate={indeterminate}
                    disabled={disabled}
                    readOnly={readOnly}
                    required={required}
                    name={name}
                    id={id}
                    aria-label={ariaLabel}
                >
                    <BaseCheckbox.Indicator className={styles.indicator}>
                        {shape === "round"
                            ? <span className={styles.dot} />
                            : <Icon name={indeterminate ? "remove" : "check"} size="sm" />}
                    </BaseCheckbox.Indicator>
                </BaseCheckbox.Root>
            </span>
            {hasLabel && <span className={styles.label}>{label}</span>}
        </label>
    );
});

Checkbox.displayName = "Checkbox";
