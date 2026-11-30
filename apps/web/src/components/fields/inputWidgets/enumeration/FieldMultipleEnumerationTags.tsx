import type { IFieldEnumeration, IFieldMultiple, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { enumerationItem, enumerationItems } from 'herp-types';
import { Autocomplete, Chip, Icon } from 'herp-ui';
import { useMemo, type ReactNode } from 'react';
import { useFormActions } from '../../../forms/formContext/FormContext';
import { useT } from '../../../translation/Translation';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import type { FieldInputMargin } from '../../FieldUtils';
import { getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { enumerationItemText } from '../../enumerationItemText';
import { enumerationItemColor } from '../../displayWidgets/enumeration/EnumerationChip';
import { getHid } from '../../../../utils/helper';
import { useFieldPresentation } from '../../fieldPresentation';
import styles from '../inputSpacing.module.css';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Tags input widget of a multiple field of enumeration values, on herp-ui's Autocomplete: the
 * chosen values are chips in the box in the colour and with the icon of their item (the colour comes
 * from the field's items, the widget holds none), the list offers each value as such a chip. Adding
 * and removing go through the form's multiple-value actions, one value at a time. Honours the label
 * placement like FieldStringDefault and leaves the field description out in a `strip` wrapper.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

type Option = {
    key: string;
    label: string;
}

type IFieldEnumerationTagsWidgetConfiguration = IValues;

/** The outer spacing classes of the herp-ui field root, as in FieldStringDefault. */
const marginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormal,
    dense: styles.spacingDense,
    none: undefined,
};

const labelledMarginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormalLabelled,
    dense: styles.spacingDenseLabelled,
    none: undefined,
};

function FieldMultipleEnumerationTags(props: IFieldsInputWidgetProps<Array<string>, IFieldMultiple, IFieldWidget<IFieldEnumerationTagsWidgetConfiguration>>) {
    const t = useT();
    const { value, field, error, errorShow, schemaPath, onBlur, onFocus, editedUsers, focusingUsers, widget, overrides, formConfiguration } = props;
    const { prefix, suffix } = useFieldAffixes(field);
    const fieldValue: Array<string> = useMemo(() => (value === undefined || value === null) ? [] : value, [value]);
    const path = props.path ? props.path : [];
    const formActions = useFormActions();
    const textFieldOverrides = getTextFieldOverrides(overrides, path);
    const disabled = isFieldInputDisabled(field, formConfiguration);

    // A left label row labels the input (`<label htmlFor>`), so the widget drops its own label.
    const { externalLabel, compact } = useFieldPresentation();
    const label = externalLabel ? undefined : t(field.label);
    const hideLabel = externalLabel || textFieldOverrides.props.hideLabel;
    const labelVisible = !!label && !hideLabel;
    const margin = compact || externalLabel ? "none" : textFieldOverrides.margin ?? "normal";

    const itemField = field.items as IFieldEnumeration;
    const options: Option[] = Object.entries(enumerationItems(itemField)).map(([key, item]) => ({ key, label: item.label }));
    const values: Array<Option> = fieldValue.map(key => options.find(o => o.key === key) ?? { key, label: key });

    const colorOf = (option: Option): string | undefined => enumerationItemColor(itemField, option.key);
    const iconOf = (option: Option): ReactNode => {
        const icon = enumerationItem(itemField, option.key)?.icon;
        return typeof icon === "string" && icon !== "" ? <Icon name={icon} size="sm" /> : undefined;
    };
    const textOf = (option: Option): string => enumerationItemText(itemField, option.key, t);

    // The Autocomplete reports the whole new list; the form takes one change at a time.
    const onListChange = (next: Option[]): void => {
        const nextKeys = next.map((option) => option.key);
        const removedIndex = fieldValue.findIndex((key) => !nextKeys.includes(key));
        if (removedIndex >= 0) {
            formActions.touched(path);
            formActions.removeValueFromMultiple({ schemaPath, fieldPath: [...path, removedIndex.toString()] });
            return;
        }
        for (const key of nextKeys) {
            if (!fieldValue.includes(key)) {
                formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value: key });
            }
        }
    };

    const invalid = !!(errorShow && error);
    const helperText = invalid && error
        ? t(error, {"$min": field?.options?.min ? field.options.min : 0, "$max": field?.options?.max ? field.options.max : 9999999999})
        : field.description && !compact ? t(field.description) : undefined;

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <Autocomplete<Option>
            multiple
            id={getHid(field._hid)}
            className={(labelVisible ? labelledMarginClassName : marginClassName)[margin]}
            label={label}
            hideLabel={hideLabel}
            placeholder={textFieldOverrides.props.placeholder}
            size={compact ? "small" : undefined}
            required={!field.optional}
            disabled={disabled}
            error={invalid}
            helperText={helperText}
            options={options}
            value={values}
            onChange={onListChange}
            getOptionLabel={textOf}
            getOptionKey={(option) => option.key}
            isOptionEqualToValue={(option, selected) => option.key === selected.key}
            getOptionColor={colorOf}
            renderChipIcon={iconOf}
            renderOption={(option) => <Chip label={textOf(option)} color={colorOf(option)} icon={iconOf(option)} variant={colorOf(option) ? "filled" : "outlined"} />}
            getRemoveLabel={(text) => t("Remove $value", { "$value": text })}
            startAdornment={prefix}
            endAdornment={<>
                {suffix}
                <FieldFocusingUsers focusing={focusingUsers} />
            </>}
            onBlur={() => { onBlur([...fieldValue]); }}
            onFocus={onFocus}
            noOptionsText={t("No results")}
            openLabel={t("Show options")}
            clearLabel={t("Clear")}
            disableClearable
        />
    </FieldEditedUsersDefaultWrapper>
}

// Can drop its own label for a left label row: the container decides.
FieldMultipleEnumerationTags.labelPlacement = 'inherit' as const;

export default FieldMultipleEnumerationTags;
