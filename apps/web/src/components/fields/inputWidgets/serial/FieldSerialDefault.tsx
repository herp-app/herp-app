import type { IFieldStringDefaultConfiguration } from '../string/FieldStringDefault';
import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget } from 'herp-types';
import { TextField } from 'herp-ui';
import { useT } from '../../../translation/Translation';
import type { FieldInputMargin } from '../../FieldUtils';
import { getTextFieldOverrides } from '../../FieldUtils';
import FieldStringDefault from '../string/FieldStringDefault';
import { useFormInitialValues } from '../../../forms/formContext/FormContext';
import { getHid } from '../../../../utils/helper';
import { useFieldPresentation } from '../../fieldPresentation';
import spacing from '../inputSpacing.module.css';

/**
 * @file Default input widget of a serial field: a locked herp-ui TextField (the value is generated
 * on save, so it is shown, not edited; a not yet generated or hidden value as the placeholder), a
 * plain string input in search forms. Honours the label placement (left label row, key-facts cell)
 * and renders compact without the field description in a key-facts cell.
 */

/** The class giving the TextField root its outer spacing; `none` needs none (the root has no margin). */
const marginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: spacing.spacingNormal,
    dense: spacing.spacingDense,
    none: undefined,
};

/** The same spacing while the label shows: the label above the box takes the top space itself. */
const labelledMarginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: spacing.spacingNormalLabelled,
    dense: spacing.spacingDenseLabelled,
    none: undefined,
};

function FieldSerialNumberDefaultCreate(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringDefaultConfiguration>>) {
    const t = useT();
    const { field, error, errorShow, initialValue, overrides, path } = props;
    const recordHid = getHid(useFormInitialValues());
    const hasValue = initialValue !== null && initialValue !== undefined;
    // A sensitive serial (an api-key secret) is handed out once, in the response that
    // creates the record; no later read carries it. On a saved record a missing value
    // is therefore hidden, not one that is still to be generated.
    const hidden = !hasValue && field.sensitive === true && recordHid !== "";
    const placeholder = t(hidden ? "hidden — shown once at creation" : "will be created after document is saved");
    const textFieldOverrides = getTextFieldOverrides(overrides, path);
    const { externalLabel, fieldDesign } = useFieldPresentation();
    const compact = fieldDesign === 'fact';
    const invalid = !!(errorShow && error);
    const helperText = invalid && error ? t(error) : field.description && !compact ? t(field.description) : "";
    const label = externalLabel ? undefined : t(field.label);
    const labelVisible = !!label && !textFieldOverrides.props.hideLabel;
    const margin = compact || externalLabel ? "none" : textFieldOverrides.margin ?? "normal";

    return <TextField
        id={getHid(field._hid)}
        className={(labelVisible ? labelledMarginClassName : marginClassName)[margin]}
        label={label}
        hideLabel={externalLabel}
        size={compact ? "small" : undefined}
        error={invalid}
        helperText={helperText || undefined}
        value={hasValue ? String(initialValue) : ""}
        placeholder={hasValue ? undefined : placeholder}
        locked
        {...textFieldOverrides.props}
    />;
}

function FieldSerialNumberDefault(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringDefaultConfiguration>>) {
    const { formConfiguration } = props;

    if (formConfiguration.mode === "search") {
        return <FieldStringDefault {...props} />
    }

    return <FieldSerialNumberDefaultCreate {...props} />;
}

// Can drop its own label for a left label row or a key-facts cell: the container decides.
FieldSerialNumberDefault.labelPlacement = 'inherit' as const;

export default FieldSerialNumberDefault;
