import * as React from "react";
import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { cx } from "../../utils/cx";
import styles from "./ToggleButtonGroup.module.css";

/**
 * @file herp-ui ToggleButtonGroup and ToggleButton on Base UI ToggleGroup / Toggle, the counterpart of
 * MUI's exclusive ToggleButtonGroup with the same names: one choice of a few options as a bordered
 * strip of buttons, the pressed one tinted in the selected colour. Exactly one option is pressed: a
 * press on another one reports its value through `onChange`, a press on the pressed one keeps it (the
 * app ignored MUI's `null` anyway). Arrow keys move between the buttons (Base UI). `size` small (32px)
 * or medium (36px).
 */

export interface ToggleButtonGroupProps<V extends string> {
    /** The pressed option. */
    value: V | null | undefined;
    /** Called with the option a person presses (never with the pressed one again). */
    onChange: (value: V) => void;
    /** `small` (default, 32px) or `medium` (36px). */
    size?: "small" | "medium";
    /** Accessible name of the group, already translated. */
    "aria-label"?: string;
    disabled?: boolean;
    /** The ToggleButtons. */
    children: React.ReactNode;
    /** Class on the root (layout only). */
    className?: string;
}

function ToggleButtonGroupInner<V extends string>(props: ToggleButtonGroupProps<V>, ref: React.ForwardedRef<HTMLDivElement>) {
    const { value, onChange, size = "small", "aria-label": ariaLabel, disabled = false, children, className } = props;
    return (
        <ToggleGroup
            ref={ref}
            value={value === null || value === undefined ? [] : [value]}
            onValueChange={(next: string[]) => {
                const chosen = next.find((entry) => entry !== value);
                if (chosen !== undefined) onChange(chosen as V);
            }}
            disabled={disabled}
            aria-label={ariaLabel}
            className={cx(styles.group, className)}
            data-size={size}
        >
            {children}
        </ToggleGroup>
    );
}

export const ToggleButtonGroup = React.forwardRef(ToggleButtonGroupInner) as (<V extends string>(
    props: ToggleButtonGroupProps<V> & { ref?: React.Ref<HTMLDivElement> },
) => React.ReactElement) & { displayName?: string };

ToggleButtonGroup.displayName = "ToggleButtonGroup";

export interface ToggleButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value" | "onChange"> {
    /** The option this button stands for. */
    value: string;
    /** The label, or an Icon (then set `aria-label`). */
    children: React.ReactNode;
    disabled?: boolean;
    /** Class on the button (layout only). */
    className?: string;
}

export const ToggleButton = React.forwardRef<HTMLButtonElement, ToggleButtonProps>(function ToggleButton(props, ref) {
    const { value, children, disabled = false, className, ...buttonProps } = props;
    return (
        <Toggle {...buttonProps} ref={ref} value={value} disabled={disabled} className={cx(styles.button, className)}>
            {children}
        </Toggle>
    );
});

ToggleButton.displayName = "ToggleButton";
