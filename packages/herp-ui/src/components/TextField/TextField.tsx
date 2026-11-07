import * as React from "react";
import { Field } from "@base-ui/react/field";
import { cx } from "../../utils/cx";
import styles from "./TextField.module.css";

/**
 * @file herp-ui TextField: a single-line text input on Base UI Field. The label sits above the
 * control box, helper or error text below it; `changed` (unsaved value) and `locked` (read-only,
 * borderless) are the herp field states, start/end adornments sit inside the box. Base UI wires the
 * label association, `aria-describedby` and `aria-invalid`; all looks live in TextField.module.css
 * and are driven by data attributes on the root (`data-invalid`, `data-disabled`, `data-changed`,
 * `data-locked`, `data-size`, `data-multiline`). With `multiline` the control is a textarea. Only
 * `error` makes the field invalid: Base UI's own native constraint
 * validation is kept from ever publishing an invalid state (see the root and control below).
 */

export interface TextFieldProps
    extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size" | "value" | "defaultValue" | "onChange" | "prefix" | "children"> {
    /** Rendered above the input and associated with it. */
    label?: React.ReactNode;
    /** Keeps the label for assistive technology but hides it visually. */
    hideLabel?: boolean;
    /** Text below the input; shown in the error colour when `error` is set. */
    helperText?: React.ReactNode;
    /** Marks the field invalid: error colours and `aria-invalid` on the input. */
    error?: boolean;
    /** The value has an unsaved change: warning border. */
    changed?: boolean;
    /** Read-only presentation without border or background; implies `readOnly`. */
    locked?: boolean;
    /** Control height: `medium` (default) or `small`. */
    size?: "medium" | "small";
    /** Content inside the control box before the input, e.g. a prefix or an icon button. */
    startAdornment?: React.ReactNode;
    /** Content inside the control box after the input, e.g. a suffix or presence avatars. */
    endAdornment?: React.ReactNode;
    /** Controlled value; leave `undefined` for an uncontrolled input. */
    value?: string;
    /** Initial value of an uncontrolled input. */
    defaultValue?: string;
    /** Called with the new input value on every change. */
    onValueChange?: (value: string) => void;
    /** Several lines: renders a `<textarea>` (MUI's `multiline`); Enter inserts a line break. */
    multiline?: boolean;
    /** Visible lines of a multiline field; default 3. It grows by dragging its corner. */
    rows?: number;
    /** Class on the root element (layout belongs to the caller; the root has no outer margin). */
    className?: string;
}

/** True for content worth rendering: React renders nothing for these values anyway. */
function hasContent(node: React.ReactNode): boolean {
    return node !== undefined && node !== null && node !== false && node !== "";
}

/**
 * A press on the control box itself (its padding, not the input or an adornment) focuses the input,
 * like a press on the label. `preventDefault` keeps an already focused input from blurring first,
 * so no extra blur/focus pair reaches the caller's handlers.
 */
function focusInputOnBoxPress(event: React.MouseEvent<HTMLDivElement>): void {
    if (event.target !== event.currentTarget) {
        return;
    }
    const input = event.currentTarget.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
    if (input && !input.disabled) {
        event.preventDefault();
        input.focus();
    }
}

export const TextField = React.forwardRef<HTMLInputElement, TextFieldProps>(function TextField(props, ref) {
    const {
        label,
        hideLabel = false,
        helperText,
        error = false,
        changed = false,
        locked = false,
        size = "medium",
        startAdornment,
        endAdornment,
        value,
        defaultValue,
        onValueChange,
        multiline = false,
        rows = 3,
        className,
        disabled = false,
        required = false,
        readOnly = false,
        onKeyDown,
        ...inputProps
    } = props;

    const showLabel = hasContent(label);
    const showHelperText = hasContent(helperText);

    return (
        <Field.Root
            className={cx(styles.root, className)}
            disabled={disabled}
            invalid={error}
            // Base UI counts a native `valueMissing` only on a dirty field. Besides the Enter commit
            // (stopped on the control), it revalidates on a value change while `error` is set, so
            // an emptied required field would stay invalid after `error` clears. Never dirty, a
            // missing value never counts, and an empty value has no other native error. Nothing
            // styles `data-dirty`; herp's unsaved state is `data-changed`.
            dirty={false}
            data-size={size}
            data-changed={changed ? "" : undefined}
            data-locked={locked ? "" : undefined}
            data-multiline={multiline ? "" : undefined}
        >
            {showLabel && (
                <Field.Label className={cx(styles.label, hideLabel && styles.visuallyHidden)}>
                    {label}
                    {required && <span className={styles.requiredMark} aria-hidden="true">{" *"}</span>}
                </Field.Label>
            )}
            <div className={styles.control} onMouseDown={focusInputOnBoxPress}>
                {hasContent(startAdornment) && <span className={styles.adornment} data-position="start">{startAdornment}</span>}
                <Field.Control
                    {...inputProps}
                    // A multiline field renders a textarea; the ref then points at it.
                    render={multiline ? <textarea rows={rows} /> : undefined}
                    ref={ref}
                    className={styles.input}
                    value={value}
                    defaultValue={defaultValue}
                    onValueChange={onValueChange ? (next: string) => onValueChange(next) : undefined}
                    required={required}
                    readOnly={locked || readOnly}
                    onKeyDown={(event) => {
                        // Base UI commits native constraint validation on Enter (an emptied
                        // required field, a type="email" mismatch), which would mark the field
                        // invalid while `error` is false. Its handler runs after this one, so skip
                        // it; the key press itself (implicit form submit) is left alone.
                        if (event.key === "Enter") {
                            event.preventBaseUIHandler();
                        }
                        onKeyDown?.(event);
                    }}
                />
                {hasContent(endAdornment) && <span className={styles.adornment} data-position="end">{endAdornment}</span>}
            </div>
            {showHelperText && (error
                // `match` shows the caller's text whenever `error` is set, independent of Base UI's
                // own constraint validation; both parts register themselves in aria-describedby.
                ? <Field.Error className={styles.helperText} match>{helperText}</Field.Error>
                : <Field.Description className={styles.helperText}>{helperText}</Field.Description>
            )}
        </Field.Root>
    );
});

TextField.displayName = "TextField";
