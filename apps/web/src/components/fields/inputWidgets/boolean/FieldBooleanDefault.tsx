import type { IFieldBoolean, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Checkbox, Switch } from 'herp-ui';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { useT } from '../../../translation/Translation';
import { getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { getHid } from '../../../../utils/helper';
import { useFieldPresentation } from '../../fieldPresentation';
import { useAppliesOnChange } from '../../../forms/appliesOnChange';
import spacing from '../inputSpacing.module.css';
import styles from './FieldBooleanDefault.module.css';

/**
 * @file The default input of a boolean field. In a form that saves later (a record form with its Save
 * button) it is a herp-ui Checkbox with the field label beside it (or the label in a left label row);
 * in a form that applies a change at once (a designer panel, the kanban sidebar; useAppliesOnChange)
 * it is a Switch with its word ("Yes" / "No") beside it and the field label above it (designer,
 * 2026-11-06 and 2026-11-19, handover 10.5). The description and the error sit below. The control is
 * named by the field label; the switch's word only repeats its state. A value that is not there (undefined) shows on only for a real
 * boolean `true` default. The form never seeds an unresolved `{{…}}` default or an empty text
 * (shared generateFieldState), so the switch shows off for them; any other non-boolean default
 * ('true' as text, 1) is seeded as itself, so this branch only shows it where no form state was
 * seeded — and off, as it is no boolean. A value cleared on purpose (null) shows off — the form
 * keeps that null instead of filling the default. Either way an "on" would show a value the form
 * never sends. A stored value shows as stored.
 */

interface IFieldBooleanDefaultConfiguration extends IValues {
    hideLabel?: boolean;
}

function FieldBooleanDefault(props: IFieldsInputWidgetProps<boolean, IFieldBoolean, IFieldWidget<IFieldBooleanDefaultConfiguration>>) {
    const t = useT();
    const { value, field, onChange, error, errorShow, onBlur, editedUsers, overrides, path, widget, formConfiguration } = props;
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const fieldValue: boolean = value === undefined ? field.defaultValue === true : value === null ? false : value;
    const textFieldOverrides = getTextFieldOverrides(overrides, path);
    const { externalLabel, compact } = useFieldPresentation();
    const appliesOnChange = useAppliesOnChange();

    const label = t(field.label);
    // The container labels the switch (left row), or the widget / a form override hides the label.
    const showLabel = !externalLabel && !widget?.configuration?.hideLabel && !textFieldOverrides.props.hideLabel;
    const invalid = !!(errorShow && error);
    const helper = invalid && error ? t(error) : field.description && !compact ? t(field.description) : undefined;
    const id = getHid(field._hid);
    const margin = compact || externalLabel ? 'none' : textFieldOverrides.margin ?? 'normal';
    const marginClass = margin === 'normal' ? spacing.spacingNormalLabelled : margin === 'dense' ? spacing.spacingDenseLabelled : undefined;

    const change = (next: boolean) => { onChange(next, path); onBlur(next); };
    const requiredMark = !field.optional && <span aria-hidden="true">{' *'}</span>;

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <div className={[styles.root, marginClass].filter(Boolean).join(' ')}>
            {appliesOnChange ? <>
                {showLabel && <label className={styles.label} htmlFor={id}>
                    {label}
                    {requiredMark}
                </label>}
                <Switch
                    id={id}
                    aria-label={label}
                    checked={fieldValue}
                    onCheckedChange={change}
                    label={fieldValue ? t('Yes') : t('No')}
                    disabled={disabled}
                    required={!field.optional}
                    size={compact ? 'small' : undefined}
                />
            </> : <Checkbox
                id={id}
                checked={fieldValue}
                onCheckedChange={change}
                label={showLabel ? <>{label}{requiredMark}</> : undefined}
                aria-label={showLabel ? undefined : label}
                disabled={disabled}
                required={!field.optional}
            />}
            {helper && <p className={styles.helper} data-invalid={invalid ? '' : undefined}>{helper}</p>}
        </div>
    </FieldEditedUsersDefaultWrapper>;
}

// Can drop its own label for a left label row: the container decides.
FieldBooleanDefault.labelPlacement = 'inherit' as const;

export default FieldBooleanDefault;
