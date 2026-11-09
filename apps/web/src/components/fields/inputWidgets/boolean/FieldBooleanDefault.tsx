import type { IFieldBoolean, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Switch } from 'herp-ui';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import { useT } from '../../../translation/Translation';
import { getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { getHid } from '../../../../utils/helper';
import { useFieldPresentation } from '../../fieldPresentation';
import spacing from '../inputSpacing.module.css';
import styles from './FieldBooleanDefault.module.css';

/**
 * @file The default input of a boolean field: a herp-ui Switch with its word ("Yes" / "No") beside
 * it (designer, 2026-11-06), the field label above it (or in the container: a left label row or a
 * key-facts cell), the description and the error below. The switch is named by the field label; the
 * word only repeats its state. A value that is not there (undefined) shows on only for a real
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
    const { externalLabel, fieldDesign } = useFieldPresentation();
    const compact = fieldDesign === 'fact';

    const label = t(field.label);
    // The container labels the switch (left row, key-facts cell), or the widget / a form override hides the label.
    const showLabel = !externalLabel && !widget?.configuration?.hideLabel && !textFieldOverrides.props.hideLabel;
    const invalid = !!(errorShow && error);
    const helper = invalid && error ? t(error) : field.description && !compact ? t(field.description) : undefined;
    const id = getHid(field._hid);
    const margin = compact || externalLabel ? 'none' : textFieldOverrides.margin ?? 'normal';
    const marginClass = margin === 'normal' ? spacing.spacingNormalLabelled : margin === 'dense' ? spacing.spacingDenseLabelled : undefined;

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <div className={[styles.root, marginClass].filter(Boolean).join(' ')}>
            {showLabel && <label className={styles.label} htmlFor={id}>
                {label}
                {!field.optional && <span aria-hidden="true">{' *'}</span>}
            </label>}
            <Switch
                id={id}
                aria-label={label}
                checked={fieldValue}
                onCheckedChange={(next) => { onChange(next, path); onBlur(next); }}
                label={fieldValue ? t('Yes') : t('No')}
                disabled={disabled}
                required={!field.optional}
                size={compact ? 'small' : undefined}
            />
            {helper && <p className={styles.helper} data-invalid={invalid ? '' : undefined}>{helper}</p>}
        </div>
    </FieldEditedUsersDefaultWrapper>;
}

// Can drop its own label for a left label row or a key-facts cell: the container decides.
FieldBooleanDefault.labelPlacement = 'inherit' as const;

export default FieldBooleanDefault;
