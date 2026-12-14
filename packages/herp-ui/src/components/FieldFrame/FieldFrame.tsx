import * as React from "react";
import { Field } from "@base-ui/react/field";
import { cx } from "../../utils/cx";
import { useFieldHighlight } from "../FieldHighlight/FieldHighlight";
import { Icon } from "../Icon/Icon";
import styles from "./FieldFrame.module.css";

/**
 * @file Internal frame shared by herp-ui's field components (TextField, Select, Autocomplete): Base UI
 * Field.Root with the label above (required mark, visually hidden on request), the caller's control
 * box, and helper or error text below. It carries the herp field states as data attributes on the
 * root (`data-size`, `data-changed`, `data-locked`; Base UI adds `data-invalid`, `data-disabled`) and
 * exports the control box and adornment classes, so every field looks and behaves the same. A locked
 * field shows a small lock after its label; inside a FieldHighlight the box gets a ring in its accent
 * colour (`data-highlight`). Validity
 * comes only from `error`: the root is never dirty, so Base UI's native constraint validation never
 * marks a field invalid by itself. Not exported from the package.
 */

export interface FieldFrameProps {
    label?: React.ReactNode;
    hideLabel?: boolean;
    helperText?: React.ReactNode;
    error?: boolean;
    required?: boolean;
    disabled?: boolean;
    changed?: boolean;
    locked?: boolean;
    size?: "medium" | "small";
    className?: string;
    /** Extra data attributes for the root, e.g. `{ "data-multiline": "" }`. */
    rootAttributes?: Readonly<Record<`data-${string}`, string | undefined>>;
    /** The control box (use `fieldFrameClasses.control`). */
    children: React.ReactNode;
}

/** True for content worth rendering: React renders nothing for these values anyway. */
export function hasContent(node: React.ReactNode): boolean {
    return node !== undefined && node !== null && node !== false && node !== "";
}

/** Classes of the shared control box and its adornments. */
export const fieldFrameClasses = {
    control: styles.control,
    adornment: styles.adornment,
} as const;

export function FieldFrame(props: FieldFrameProps) {
    const {
        label,
        hideLabel = false,
        helperText,
        error = false,
        required = false,
        disabled = false,
        changed = false,
        locked = false,
        size = "medium",
        className,
        rootAttributes,
        children,
    } = props;
    const highlight = useFieldHighlight();

    return (
        <Field.Root
            {...rootAttributes}
            className={cx(styles.root, className)}
            disabled={disabled}
            invalid={error}
            // Base UI counts a native `valueMissing` only on a dirty field. Besides the Enter commit
            // (stopped on TextField's control), it revalidates on a value change while `error` is
            // set, so an emptied required field would stay invalid after `error` clears. Never dirty,
            // a missing value never counts, and an empty value has no other native error. Nothing
            // styles `data-dirty`; herp's unsaved state is `data-changed`.
            dirty={false}
            data-size={size}
            data-changed={changed ? "" : undefined}
            data-locked={locked ? "" : undefined}
            data-highlight={highlight}
        >
            {hasContent(label) && (
                <Field.Label className={cx(styles.label, hideLabel && styles.visuallyHidden)}>
                    {label}
                    {required && <span className={styles.requiredMark} aria-hidden="true">{" *"}</span>}
                    {/* Locked: a small lock after the label (designer's edit board); the control is read-only. */}
                    {locked && <Icon name="lock" size="sm" className={styles.lockIcon} />}
                </Field.Label>
            )}
            {children}
            {hasContent(helperText) && (error
                // `match` shows the caller's text whenever `error` is set, independent of Base UI's
                // own constraint validation; both parts register themselves in aria-describedby.
                ? <Field.Error className={styles.helperText} match>{helperText}</Field.Error>
                : <Field.Description className={styles.helperText}>{helperText}</Field.Description>
            )}
        </Field.Root>
    );
}
