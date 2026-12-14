import type { IFieldEnumeration, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Autocomplete, Select, type SelectOption } from 'herp-ui';
import React from 'react';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { useT } from '../../../translation/Translation';
import type { FieldInputMargin } from '../../FieldUtils';
import { getSelectFieldOverrides, getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { enumerationItemMarker } from '../../EnumerationItemMarker';
import { enumerationItemText } from '../../enumerationItemText';
import { getHid } from '../../../../utils/helper';
import { useFieldPresentation } from '../../fieldPresentation';
import styles from '../inputSpacing.module.css';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Default input widget of an enumeration field, on herp-ui: a Select for up to 15 items (an
 * optional field gets a "None" entry), a searchable Autocomplete from 16 items on (countries, units,
 * time zones). Like FieldStringDefault it honours the label placement (a left label row labels the
 * box and the widget drops its own label) and renders compact in a `strip` wrapper (without the field
 * description). The Select shows each item's marker (its icon, or a dot in its colour). A form's
 * MUI-typed `SelectField` / `TextField` overrides arrive through the herp-ui adapters.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

export interface IFieldEnumerationDefaultConfiguration extends IValues {

}

/** Long lists are unusable as a plain select: from this size on the widget searches. */
const AUTOCOMPLETE_FROM = 16;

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

function FieldEnumerationDefault(props: IFieldsInputWidgetProps<string, IFieldEnumeration, IFieldWidget<IFieldEnumerationDefaultConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onBlur, error, errorShow, editedUsers, overrides, formConfiguration } = props;
    const fieldValue = value === null || value === undefined || value === "" ? null : value;
    const path = props.path ? props.path : [];
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const itemKeys = Object.keys(field.items ?? {});
    const searchable = itemKeys.length >= AUTOCOMPLETE_FROM;

    // A left label row labels the box (`<label htmlFor>`), so the widget drops its own label.
    const { externalLabel, compact } = useFieldPresentation();
    const selectOverrides = getSelectFieldOverrides(overrides, path);
    const textOverrides = getTextFieldOverrides(overrides, path);
    const hideLabel = externalLabel || (searchable ? textOverrides.props.hideLabel : selectOverrides.props.hideLabel);
    const label = externalLabel ? undefined : t(field.label);
    const labelVisible = !!label && !hideLabel;
    const margin = compact || externalLabel ? "none" : (searchable ? textOverrides.margin : selectOverrides.margin) ?? "normal";
    const className = (labelVisible ? labelledMarginClassName : marginClassName)[margin];

    const invalid = !!(errorShow && error);
    const helperText = invalid && error ? t(error) : field.description && !compact ? t(field.description) : undefined;
    const { prefix, suffix } = useFieldAffixes(field);
    const shared = {
        id: getHid(field._hid),
        className,
        label,
        hideLabel,
        helperText,
        error: invalid,
        required: !field.optional,
        locked: disabled,
        size: compact ? "small" as const : undefined,
        startAdornment: prefix,
    };

    if (searchable) {
        return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <Autocomplete<string>
                {...shared}
                options={itemKeys}
                value={fieldValue}
                getOptionLabel={(key) => enumerationItemText(field, key, t)}
                onChange={(next) => { onChange(next ?? null, path); }}
                onBlur={() => { onBlur(fieldValue ?? ""); }}
                placeholder={textOverrides.props.placeholder}
                noOptionsText={t("No results")}
                openLabel={t("Show options")}
                clearLabel={t("Clear")}
                disableClearable={!field.optional}
            />
        </FieldEditedUsersDefaultWrapper>;
    }

    const options: SelectOption[] = itemKeys.map((key) => {
        const text = enumerationItemText(field, key, t);
        return { value: key, label: text, textLabel: text, icon: enumerationItemMarker(field, key) };
    });

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <Select
            {...shared}
            options={options}
            value={fieldValue}
            onValueChange={(next) => { onChange(next, path); }}
            onBlur={() => { onBlur(fieldValue ?? ""); }}
            emptyOption={field.optional ? t("None") : undefined}
            placeholder={selectOverrides.props.placeholder}
            endAdornment={suffix}
        />
    </FieldEditedUsersDefaultWrapper>;
}

// Can drop its own label for a left label row: the container decides.
FieldEnumerationDefault.labelPlacement = 'inherit' as const;

export default FieldEnumerationDefault;
