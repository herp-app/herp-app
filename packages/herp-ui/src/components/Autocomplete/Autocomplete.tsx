import * as React from "react";
import { Combobox } from "@base-ui/react/combobox";
import { cx } from "../../utils/cx";
import { FieldFrame, fieldFrameClasses, hasContent } from "../FieldFrame/FieldFrame";
import { Icon } from "../Icon/Icon";
import { Spinner } from "../Button/Spinner";
import { chipColorAttributes } from "../Chip/Chip";
import chipStyles from "../Chip/Chip.module.css";
import styles from "./Autocomplete.module.css";

/**
 * @file herp-ui Autocomplete: type to find and choose one value or several from a list of objects, on
 * Base UI Combobox, the counterpart of MUI's Autocomplete with its main props (`options`, `value`,
 * `onChange`, `getOptionLabel`, `isOptionEqualToValue`, `renderOption`, `multiple`, `loading`,
 * `noOptionsText`, `onInputChange`, `onOpen` / `onClose`, `filterOptions`, `disableClearable`). The
 * field itself is built in (TextField's frame), so there is no `renderInput`; the chosen values of
 * `multiple` show as chips in the box. `filterOptions={false}` leaves filtering to the caller (server
 * search). Buttons and chips need translated names: `openLabel`, `clearLabel`, `getRemoveLabel`.
 */

interface AutocompleteBaseProps<T> {
    label?: React.ReactNode;
    hideLabel?: boolean;
    helperText?: React.ReactNode;
    error?: boolean;
    changed?: boolean;
    locked?: boolean;
    required?: boolean;
    disabled?: boolean;
    readOnly?: boolean;
    size?: "medium" | "small";
    placeholder?: string;
    /** The choices (for server search: the current results). */
    options: ReadonlyArray<T>;
    /** Text of an option, for the input, typeahead and filtering; default `String(option)`. */
    getOptionLabel?: (option: T) => string;
    /** Whether an option is the chosen value; default identity. Needed for objects from a server. */
    isOptionEqualToValue?: (option: T, value: T) => boolean;
    /** Stable key of an option; default its label. */
    getOptionKey?: (option: T) => string;
    /** Content of an option row; default its label. */
    renderOption?: (option: T) => React.ReactNode;
    /** `false` turns client filtering off (the caller filters, e.g. a server search); or a custom test. */
    filterOptions?: false | ((option: T, query: string) => boolean);
    /** The text in the input, controlled. */
    inputValue?: string;
    /**
     * Called when the input text changes, with MUI's reason: `input` (the person typed), `clear` (the
     * clear button or an emptied input) or `reset` (a choice set the text to its label).
     */
    onInputChange?: (inputValue: string, reason: AutocompleteInputChangeReason) => void;
    onOpen?: () => void;
    onClose?: () => void;
    /** Shows a spinner and `loadingText` in the list. */
    loading?: boolean;
    loadingText?: React.ReactNode;
    /** Shown when nothing matches. */
    noOptionsText?: React.ReactNode;
    /** Hides the clear button. */
    disableClearable?: boolean;
    /** Accessible name of the arrow button, already translated (e.g. "Open list"). */
    openLabel: string;
    /** Accessible name of the clear button, already translated (e.g. "Clear"). */
    clearLabel: string;
    /** Content before the input inside the box. */
    startAdornment?: React.ReactNode;
    /** Content after the input, before the buttons (a unit, presence avatars). */
    endAdornment?: React.ReactNode;
    /** Called when the input gets focus. */
    onFocus?: React.FocusEventHandler<HTMLInputElement>;
    /** Called when the input loses focus (forms commit the value here). */
    onBlur?: React.FocusEventHandler<HTMLInputElement>;
    name?: string;
    id?: string;
    className?: string;
}

interface AutocompleteSingleProps<T> extends AutocompleteBaseProps<T> {
    multiple?: false;
    value?: T | null;
    defaultValue?: T | null;
    onChange?: (value: T | null) => void;
    getRemoveLabel?: undefined;
}

interface AutocompleteMultipleProps<T> extends AutocompleteBaseProps<T> {
    /** Several values, shown as chips in the box. */
    multiple: true;
    value?: ReadonlyArray<T>;
    defaultValue?: ReadonlyArray<T>;
    onChange?: (value: T[]) => void;
    /** Accessible name of a chip's remove button, already translated (e.g. "Remove Sale"). */
    getRemoveLabel: (optionLabel: string) => string;
    /** Colour of a chosen value's chip: an accent key, a semantic or MUI colour name, or a hex value. */
    getOptionColor?: (option: T) => string | undefined;
    /** Content before a chosen value's label in its chip, e.g. a small Avatar. */
    renderChipIcon?: (option: T) => React.ReactNode;
}

export type AutocompleteProps<T> = AutocompleteSingleProps<T> | AutocompleteMultipleProps<T>;

/** Why the input text changed, in MUI's terms. */
export type AutocompleteInputChangeReason = "input" | "clear" | "reset";

/** Base UI's change reasons mapped onto MUI's three. */
function toInputChangeReason(reason: string): AutocompleteInputChangeReason {
    if (reason === "input-change") return "input";
    if (reason === "input-clear" || reason === "clear-press") return "clear";
    return "reset";
}

function AutocompleteInner<T>(props: AutocompleteProps<T>, ref: React.ForwardedRef<HTMLInputElement>) {
    const {
        label,
        hideLabel,
        helperText,
        error = false,
        changed = false,
        locked = false,
        required = false,
        disabled = false,
        readOnly = false,
        size = "medium",
        placeholder,
        options,
        getOptionLabel = (option: T) => String(option),
        isOptionEqualToValue,
        getOptionKey,
        renderOption,
        filterOptions,
        inputValue,
        onInputChange,
        onOpen,
        onClose,
        loading = false,
        loadingText,
        noOptionsText,
        disableClearable = false,
        openLabel,
        clearLabel,
        startAdornment,
        endAdornment,
        onFocus,
        onBlur,
        name,
        id,
        className,
    } = props;

    const keyOf = getOptionKey ?? getOptionLabel;
    const filter = filterOptions === false
        ? null
        : filterOptions
            ? (item: T, query: string) => filterOptions(item, query)
            : undefined;

    const rootProps = {
        items: options as T[],
        itemToStringLabel: getOptionLabel,
        isItemEqualToValue: isOptionEqualToValue,
        filter,
        inputValue,
        onInputValueChange: onInputChange
            ? (next: string, details: { reason: string }) => onInputChange(next, toInputChangeReason(details.reason))
            : undefined,
        onOpenChange: (open: boolean) => {
            if (open) onOpen?.();
            else onClose?.();
        },
        name,
        id,
        disabled,
        readOnly: locked || readOnly,
        required,
    };

    const actions = (
        <span className={styles.actions}>
            {hasContent(endAdornment) && <span className={fieldFrameClasses.adornment}>{endAdornment}</span>}
            {loading && <Spinner className={styles.spinner} />}
            {!disableClearable && !locked && (
                <Combobox.Clear className={styles.actionButton} aria-label={clearLabel}>
                    <Icon name="close" size="sm" />
                </Combobox.Clear>
            )}
            {!locked && (
                <Combobox.Trigger className={styles.actionButton} aria-label={openLabel}>
                    <Icon name="arrow_drop_down" size="md" />
                </Combobox.Trigger>
            )}
        </span>
    );

    const input = <Combobox.Input ref={ref} className={styles.input} placeholder={placeholder} onFocus={onFocus} onBlur={onBlur} />;

    const popup = (
        <Combobox.Portal>
            <Combobox.Positioner className={styles.positioner} sideOffset={4}>
                <Combobox.Popup className={styles.popup} aria-busy={loading || undefined}>
                    <Combobox.Status className={styles.status}>
                        {loading && hasContent(loadingText) ? loadingText : null}
                    </Combobox.Status>
                    {!loading && (
                        <Combobox.Empty className={styles.status}>{noOptionsText}</Combobox.Empty>
                    )}
                    <Combobox.List className={styles.list}>
                        {(option: T) => (
                            <Combobox.Item key={keyOf(option)} value={option} className={styles.item}>
                                <Combobox.ItemIndicator className={styles.indicator}>
                                    <Icon name="check" size="sm" />
                                </Combobox.ItemIndicator>
                                <span className={styles.itemText}>{renderOption ? renderOption(option) : getOptionLabel(option)}</span>
                            </Combobox.Item>
                        )}
                    </Combobox.List>
                </Combobox.Popup>
            </Combobox.Positioner>
        </Combobox.Portal>
    );

    const frame = (control: React.ReactNode) => (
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
        >
            {control}
        </FieldFrame>
    );

    if (props.multiple) {
        const { getRemoveLabel, getOptionColor, renderChipIcon } = props;
        return frame(
            <Combobox.Root<T, true>
                {...rootProps}
                multiple
                value={props.value === undefined ? undefined : [...props.value]}
                defaultValue={props.defaultValue === undefined ? undefined : [...props.defaultValue]}
                onValueChange={props.onChange ? (next: T[]) => props.onChange?.(next) : undefined}
            >
                <Combobox.InputGroup className={cx(fieldFrameClasses.control, styles.group, styles.multiple)}>
                    {hasContent(startAdornment) && <span className={fieldFrameClasses.adornment}>{startAdornment}</span>}
                    <Combobox.Chips className={styles.chips}>
                        <Combobox.Value>
                            {(selected: T[]) => selected.map((option) => {
                                const optionLabel = getOptionLabel(option);
                                // The chosen value looks like a herp-ui Chip: outlined, or filled in its colour.
                                const color = chipColorAttributes(getOptionColor?.(option));
                                const icon = renderChipIcon?.(option);
                                return (
                                    <Combobox.Chip
                                        key={keyOf(option)}
                                        className={cx(chipStyles.root, styles.chip)}
                                        style={color.style}
                                        data-size="small"
                                        data-variant={color.accent || color.picked ? "filled" : "outlined"}
                                        data-accent={color.accent}
                                        data-picked={color.picked ? "" : undefined}
                                        aria-label={optionLabel}
                                    >
                                        {icon !== undefined && icon !== null && <span className={chipStyles.avatar}>{icon}</span>}
                                        {color.picked && icon === undefined && <span className={chipStyles.dot} aria-hidden="true" />}
                                        <span className={chipStyles.label}>{optionLabel}</span>
                                        {!locked && !disabled && (
                                            <Combobox.ChipRemove className={chipStyles.delete} aria-label={getRemoveLabel(optionLabel)}>
                                                <Icon name="close" size="sm" />
                                            </Combobox.ChipRemove>
                                        )}
                                    </Combobox.Chip>
                                );
                            })}
                        </Combobox.Value>
                        {input}
                    </Combobox.Chips>
                    {actions}
                </Combobox.InputGroup>
                {popup}
            </Combobox.Root>,
        );
    }

    return frame(
        <Combobox.Root<T>
            {...rootProps}
            value={props.value}
            defaultValue={props.defaultValue}
            onValueChange={props.onChange ? (next: T | null) => props.onChange?.(next) : undefined}
        >
            <Combobox.InputGroup className={cx(fieldFrameClasses.control, styles.group)}>
                {hasContent(startAdornment) && <span className={fieldFrameClasses.adornment}>{startAdornment}</span>}
                {input}
                {actions}
            </Combobox.InputGroup>
            {popup}
        </Combobox.Root>,
    );
}

/** Generic forwardRef: `<Autocomplete<Product> … />` keeps its option type. */
export const Autocomplete = React.forwardRef(AutocompleteInner) as (<T>(
    props: AutocompleteProps<T> & { ref?: React.Ref<HTMLInputElement> },
) => React.ReactElement | null) & { displayName?: string };

Autocomplete.displayName = "Autocomplete";
