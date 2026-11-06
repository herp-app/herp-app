import * as React from "react";
import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { cx } from "../../utils/cx";
import styles from "./Switch.module.css";

/**
 * @file herp-ui Switch: an on/off control on Base UI Switch, the counterpart of MUI's Switch plus
 * FormControlLabel. `label` sits to the right inside an enclosing `<label>` (Base UI's labelling
 * pattern), so a click on the word toggles too; the boolean field shows its value word there
 * ("Yes" / "No"). Changes arrive as `onCheckedChange(checked)`, like TextField's `onValueChange`.
 * The on track uses the readable blue, the thumb the surface colour, sizes come from the tokens.
 */

export interface SwitchProps {
    /** Controlled state; leave `undefined` for an uncontrolled switch. */
    checked?: boolean;
    /** Initial state of an uncontrolled switch. */
    defaultChecked?: boolean;
    /** Called with the new state on every toggle. */
    onCheckedChange?: (checked: boolean) => void;
    /** Text to the right, already translated; also the accessible name. */
    label?: React.ReactNode;
    /** Accessible name when there is no visible `label`. */
    "aria-label"?: string;
    /** `medium` (36 × 20px, default) or `small` (28 × 16px). */
    size?: "medium" | "small";
    disabled?: boolean;
    readOnly?: boolean;
    required?: boolean;
    /** Form field name of the hidden input. */
    name?: string;
    /** Id of the hidden input. */
    id?: string;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

export const Switch = React.forwardRef<HTMLSpanElement, SwitchProps>(function Switch(props, ref) {
    const {
        checked,
        defaultChecked,
        onCheckedChange,
        label,
        "aria-label": ariaLabel,
        size = "medium",
        disabled = false,
        readOnly = false,
        required = false,
        name,
        id,
        className,
    } = props;

    const control = (
        <BaseSwitch.Root
            ref={ref}
            className={styles.track}
            checked={checked}
            defaultChecked={defaultChecked}
            onCheckedChange={onCheckedChange ? (next: boolean) => onCheckedChange(next) : undefined}
            disabled={disabled}
            readOnly={readOnly}
            required={required}
            name={name}
            id={id}
            aria-label={ariaLabel}
        >
            <BaseSwitch.Thumb className={styles.thumb} />
        </BaseSwitch.Root>
    );

    const hasLabel = label !== undefined && label !== null && label !== false && label !== "";

    return (
        <label className={cx(styles.root, className)} data-size={size} data-disabled={disabled ? "" : undefined}>
            {control}
            {hasLabel && <span className={styles.label}>{label}</span>}
        </label>
    );
});

Switch.displayName = "Switch";
