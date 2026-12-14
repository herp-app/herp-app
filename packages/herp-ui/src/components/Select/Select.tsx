import * as React from "react";
import { Select as BaseSelect } from "@base-ui/react/select";
import { cx } from "../../utils/cx";
import { FieldFrame, fieldFrameClasses, hasContent } from "../FieldFrame/FieldFrame";
import { Icon } from "../Icon/Icon";
import styles from "./Select.module.css";

/**
 * @file herp-ui Select: choose one value (or several) from a short fixed list, on Base UI Select,
 * the counterpart of MUI's Select inside FormControl + InputLabel. It shares TextField's frame (label
 * above, helper / error below, `changed`, `locked`, sizes) and the value format of the enumeration
 * fields: string keys. The options come as an `options` array instead of MenuItem children;
 * `emptyOption` adds the "none" choice of an optional field, an option's `group` puts it under a
 * heading. The popup opens below the box, at least
 * as wide, with a check before the chosen entry. A locked or read-only Select never opens its list.
 * For long or searchable lists use Autocomplete.
 */

export interface SelectOption {
    /** The stored key. */
    value: string;
    /** The text shown, already translated. */
    label: React.ReactNode;
    /** Text for typeahead when `label` is not plain text. */
    textLabel?: string;
    disabled?: boolean;
    /** Icon before the label, usually `<Icon name="…" size="md" />`. */
    icon?: React.ReactNode;
    /**
     * Heading the option sits under, already translated. Consecutive options with the same group
     * share one heading (MUI's ListSubheader); options without a group stand outside any group.
     */
    group?: string;
}

interface SelectBaseProps {
    /** Rendered above the box and associated with it. */
    label?: React.ReactNode;
    /** Keeps the label for assistive technology but hides it visually. */
    hideLabel?: boolean;
    /** Text below the box; in the error colour when `error` is set. */
    helperText?: React.ReactNode;
    error?: boolean;
    /** The value has an unsaved change: warning border. */
    changed?: boolean;
    /** Read-only presentation without border or arrow. */
    locked?: boolean;
    required?: boolean;
    disabled?: boolean;
    readOnly?: boolean;
    /** Control height: `medium` (default) or `small`. */
    size?: "medium" | "small";
    /** The choices. */
    options: ReadonlyArray<SelectOption>;
    /** Shown while nothing is chosen. */
    placeholder?: React.ReactNode;
    /** Content before the value inside the box. */
    startAdornment?: React.ReactNode;
    /** Content after the value, before the arrow (e.g. a unit). */
    endAdornment?: React.ReactNode;
    /** Called when the box gets keyboard or pointer focus. */
    onFocus?: React.FocusEventHandler<HTMLButtonElement>;
    /** Called when the box loses focus (forms commit the value here). */
    onBlur?: React.FocusEventHandler<HTMLButtonElement>;
    /** Form field name of the hidden input. */
    name?: string;
    /** Id of the select. */
    id?: string;
    /** Class on the root element (layout only; the root has no outer margin). */
    className?: string;
}

interface SelectSingleProps extends SelectBaseProps {
    multiple?: false;
    /** The chosen key, or null for none. */
    value?: string | null;
    defaultValue?: string | null;
    onValueChange?: (value: string | null) => void;
    /** Adds a first entry that clears the value (an optional field's "none"), with this label. */
    emptyOption?: React.ReactNode;
}

interface SelectMultipleProps extends SelectBaseProps {
    /** Several values; the box lists their labels. */
    multiple: true;
    value?: ReadonlyArray<string>;
    defaultValue?: ReadonlyArray<string>;
    onValueChange?: (value: string[]) => void;
    emptyOption?: undefined;
}

export type SelectProps = SelectSingleProps | SelectMultipleProps;

/** A run of consecutive options with the same group (or none), in the given order. */
interface OptionRun {
    group: string | undefined;
    /** Position of the run, a stable key for its group. */
    index: number;
    options: SelectOption[];
}

function groupRuns(options: ReadonlyArray<SelectOption>): OptionRun[] {
    const runs: OptionRun[] = [];
    for (const option of options) {
        const last = runs[runs.length - 1];
        if (last && last.group === option.group) last.options.push(option);
        else runs.push({ group: option.group, index: runs.length, options: [option] });
    }
    return runs;
}

export const Select = React.forwardRef<HTMLButtonElement, SelectProps>(function Select(props, ref) {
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
        options,
        placeholder,
        startAdornment,
        endAdornment,
        onFocus,
        onBlur,
        name,
        id,
        className,
    } = props;

    const labels = React.useMemo(() => {
        const map: Record<string, React.ReactNode> = {};
        for (const option of options) map[option.value] = option.label;
        return map;
    }, [options]);

    const rootProps = {
        items: labels,
        name,
        id,
        disabled,
        readOnly: locked || readOnly,
        required,
    };

    const trigger = (
        <BaseSelect.Trigger ref={ref} className={cx(fieldFrameClasses.control, styles.trigger)} onFocus={onFocus} onBlur={onBlur}>
            {hasContent(startAdornment) && <span className={fieldFrameClasses.adornment}>{startAdornment}</span>}
            <BaseSelect.Value className={styles.value} placeholder={props.emptyOption ?? placeholder}>
                {props.multiple
                    ? (selected: string[]) => (selected.length === 0
                        ? <span className={styles.placeholder}>{placeholder}</span>
                        : selected.map((key, index) => (
                            <React.Fragment key={key}>{index > 0 && ", "}{labels[key] ?? key}</React.Fragment>
                        )))
                    : undefined}
            </BaseSelect.Value>
            {hasContent(endAdornment) && <span className={fieldFrameClasses.adornment}>{endAdornment}</span>}
            <BaseSelect.Icon className={styles.icon}>
                <Icon name="arrow_drop_down" size="md" />
            </BaseSelect.Icon>
        </BaseSelect.Trigger>
    );

    const renderItem = (option: SelectOption) => (
        <BaseSelect.Item
            key={option.value}
            value={option.value}
            label={option.textLabel}
            disabled={option.disabled}
            className={styles.item}
        >
            <BaseSelect.ItemIndicator className={styles.indicator}>
                <Icon name="check" size="sm" />
            </BaseSelect.ItemIndicator>
            {option.icon !== undefined && <span className={styles.itemIcon}>{option.icon}</span>}
            <BaseSelect.ItemText className={styles.itemText}>{option.label}</BaseSelect.ItemText>
        </BaseSelect.Item>
    );

    // Base UI opens a read-only list (it only blocks the choice); a locked field shows no list at all.
    const popup = locked || readOnly ? null : (
        <BaseSelect.Portal>
            <BaseSelect.Positioner className={styles.positioner} sideOffset={4} alignItemWithTrigger={false}>
                <BaseSelect.Popup className={styles.popup}>
                    <BaseSelect.List className={styles.list}>
                        {!props.multiple && props.emptyOption !== undefined && (
                            <BaseSelect.Item value={null} className={styles.item}>
                                <BaseSelect.ItemIndicator className={styles.indicator}>
                                    <Icon name="check" size="sm" />
                                </BaseSelect.ItemIndicator>
                                <BaseSelect.ItemText className={cx(styles.itemText, styles.placeholder)}>{props.emptyOption}</BaseSelect.ItemText>
                            </BaseSelect.Item>
                        )}
                        {groupRuns(options).map((run) => (run.group === undefined
                            ? run.options.map(renderItem)
                            : (
                                <BaseSelect.Group key={`group:${run.index}`} className={styles.group}>
                                    <BaseSelect.GroupLabel className={styles.groupLabel}>{run.group}</BaseSelect.GroupLabel>
                                    {run.options.map(renderItem)}
                                </BaseSelect.Group>
                            )))}
                    </BaseSelect.List>
                </BaseSelect.Popup>
            </BaseSelect.Positioner>
        </BaseSelect.Portal>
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
        >
            {props.multiple
                ? (
                    <BaseSelect.Root<string, true>
                        {...rootProps}
                        multiple
                        value={props.value === undefined ? undefined : [...props.value]}
                        defaultValue={props.defaultValue === undefined ? undefined : [...props.defaultValue]}
                        onValueChange={props.onValueChange ? (next: string[]) => props.onValueChange?.(next) : undefined}
                    >
                        {trigger}
                        {popup}
                    </BaseSelect.Root>
                )
                : (
                    <BaseSelect.Root<string | null>
                        {...rootProps}
                        value={props.value}
                        defaultValue={props.defaultValue}
                        onValueChange={props.onValueChange ? (next: string | null) => props.onValueChange?.(next) : undefined}
                    >
                        {trigger}
                        {popup}
                    </BaseSelect.Root>
                )}
        </FieldFrame>
    );
});

Select.displayName = "Select";
