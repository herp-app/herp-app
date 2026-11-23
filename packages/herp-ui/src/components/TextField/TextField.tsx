import * as React from "react";
import { Field } from "@base-ui/react/field";
import { cx } from "../../utils/cx";
import { FieldFrame, fieldFrameClasses, hasContent } from "../FieldFrame/FieldFrame";
import styles from "./TextField.module.css";

/**
 * @file herp-ui TextField: a single-line text input on Base UI Field. The label sits above the
 * control box, helper or error text below it; `changed` (unsaved value) and `locked` (read-only,
 * borderless) are the herp field states, start/end adornments sit inside the box. Base UI wires the
 * label association, `aria-describedby` and `aria-invalid`; all looks live in TextField.module.css
 * and are driven by data attributes on the root (`data-invalid`, `data-disabled`, `data-changed`,
 * `data-locked`, `data-size`, `data-multiline`). With `multiline` the control is a textarea; with
 * `autoResize` it grows with its text between `rows` and `maxRows`. The browser does that sizing
 * (`field-sizing: content` in the stylesheet), no script measures the text. A browser without it
 * shows the textarea at `rows` lines with the corner grip, as without `autoResize`. Only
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
    /**
     * Visible lines of a multiline field; default 3. It grows by dragging its corner. With
     * `autoResize` it is the lowest number of lines.
     */
    rows?: number;
    /** A multiline field grows with its text, from `rows` lines on (MUI's `minRows` behaviour). */
    autoResize?: boolean;
    /** The most lines an `autoResize` field grows to; longer text scrolls. Without it there is no limit. */
    maxRows?: number;
    /** Class on the root element (layout belongs to the caller; the root has no outer margin). */
    className?: string;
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
        autoResize = false,
        maxRows,
        className,
        style,
        disabled = false,
        required = false,
        readOnly = false,
        onKeyDown,
        ...inputProps
    } = props;

    // A growing textarea gets its line limits as custom properties, the stylesheet turns them into
    // heights. The rows attribute stays for browsers that do not size a textarea by its content.
    const grows = multiline && autoResize;
    const limited = grows && maxRows !== undefined;
    const controlStyle = grows
        ? ({ ...style, "--text-field-rows": rows, ...(limited ? { "--text-field-max-rows": maxRows } : {}) } as React.CSSProperties)
        : style;
    const textarea = (
        <textarea rows={rows} data-auto-resize={grows ? "" : undefined} data-max-rows={limited ? "" : undefined} />
    );

    return (
        <FieldFrame
            className={className}
            label={label}
            hideLabel={hideLabel}
            helperText={helperText}
            error={error}
            required={required}
            disabled={disabled}
            changed={changed}
            locked={locked}
            size={size}
            rootAttributes={{ "data-multiline": multiline ? "" : undefined }}
        >
            <div className={cx(fieldFrameClasses.control, styles.control)} onMouseDown={focusInputOnBoxPress}>
                {hasContent(startAdornment) && <span className={fieldFrameClasses.adornment} data-position="start">{startAdornment}</span>}
                <Field.Control
                    {...inputProps}
                    // A multiline field renders a textarea; the ref then points at it.
                    render={multiline ? textarea : undefined}
                    ref={ref}
                    className={styles.input}
                    style={controlStyle}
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
                {hasContent(endAdornment) && <span className={fieldFrameClasses.adornment} data-position="end">{endAdornment}</span>}
            </div>
        </FieldFrame>
    );
});

TextField.displayName = "TextField";
