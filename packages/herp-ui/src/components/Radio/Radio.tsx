import * as React from "react";
import { Radio as BaseRadio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import { cx } from "../../utils/cx";
import styles from "./Radio.module.css";

/**
 * @file herp-ui RadioGroup and Radio on Base UI RadioGroup and Radio, the counterparts of MUI's
 * RadioGroup and Radio inside a FormControlLabel: a single choice among a few options shown at once.
 * The group carries the choice (`value`, `onValueChange(value)`), an optional visible `label` that
 * names it, and `row` for a line instead of a column. A Radio brings its own `label` to the right
 * inside an enclosing `<label>` (like the Checkbox), so a click on the text chooses too, and an
 * optional `description` below the label that also describes the radio for assistive technology.
 * The control is an 18px ring in a 32px hit area; chosen it shows a blue dot. Arrow keys move the
 * choice (Base UI).
 */

export interface RadioGroupProps<V extends string>
    extends Omit<React.HTMLAttributes<HTMLDivElement>, "defaultValue" | "onChange" | "aria-label"> {
    /** The chosen value. */
    value?: V;
    /** The initially chosen value of an uncontrolled group. */
    defaultValue?: V;
    /** Called with the value of the radio a person chooses. */
    onValueChange?: (value: V) => void;
    /** Visible heading above the radios, already translated; also the group's accessible name. */
    label?: React.ReactNode;
    /** Accessible name of the group when there is no visible `label`, already translated. */
    "aria-label"?: string;
    /** Lays the radios out in a wrapping line instead of a column. */
    row?: boolean;
    /** Greys every radio out and ignores choices. */
    disabled?: boolean;
    /** Shows the choice but ignores changes. */
    readOnly?: boolean;
    /** Form field name of the hidden input. */
    name?: string;
    /** The Radios. */
    children: React.ReactNode;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

function RadioGroupInner<V extends string>(props: RadioGroupProps<V>, ref: React.ForwardedRef<HTMLDivElement>) {
    const {
        value,
        defaultValue,
        onValueChange,
        label,
        row = false,
        disabled = false,
        readOnly = false,
        name,
        children,
        className,
        ...rootProps
    } = props;
    const labelId = React.useId();
    const hasLabel = label !== undefined && label !== null && label !== false && label !== "";

    return (
        <BaseRadioGroup
            {...rootProps}
            ref={ref}
            className={cx(styles.group, className)}
            value={value}
            defaultValue={defaultValue}
            onValueChange={onValueChange ? (next: unknown) => onValueChange(next as V) : undefined}
            disabled={disabled}
            readOnly={readOnly}
            name={name}
            aria-labelledby={hasLabel ? labelId : undefined}
            data-row={row ? "" : undefined}
        >
            {hasLabel && <div id={labelId} className={styles.groupLabel}>{label}</div>}
            <div className={styles.items}>{children}</div>
        </BaseRadioGroup>
    );
}

/** A single choice among a few options shown at once (Base UI RadioGroup). */
export const RadioGroup = React.forwardRef(RadioGroupInner) as (<V extends string>(
    props: RadioGroupProps<V> & { ref?: React.Ref<HTMLDivElement> },
) => React.ReactElement) & { displayName?: string };

RadioGroup.displayName = "RadioGroup";

export interface RadioProps {
    /** The value the group reports when this radio is chosen. */
    value: string;
    /** Text to the right of the ring, already translated; also the accessible name. */
    label: React.ReactNode;
    /** A second line under the label, already translated; it also describes the radio. */
    description?: React.ReactNode;
    disabled?: boolean;
    /** Class on the root element (the enclosing label; layout only). */
    className?: string;
}

export const Radio = React.forwardRef<HTMLSpanElement, RadioProps>(function Radio(props, ref) {
    const { value, label, description, disabled = false, className } = props;
    const descriptionId = React.useId();
    const hasDescription = description !== undefined && description !== null && description !== false && description !== "";

    return (
        <label className={cx(styles.item, className)} data-disabled={disabled ? "" : undefined}>
            <span className={styles.hitArea}>
                <BaseRadio.Root
                    ref={ref}
                    value={value}
                    disabled={disabled}
                    className={styles.ring}
                    aria-describedby={hasDescription ? descriptionId : undefined}
                >
                    <BaseRadio.Indicator className={styles.dot} />
                </BaseRadio.Root>
            </span>
            <span className={styles.text}>
                <span className={styles.label}>{label}</span>
                {hasDescription && <span id={descriptionId} className={styles.description}>{description}</span>}
            </span>
        </label>
    );
});

Radio.displayName = "Radio";
