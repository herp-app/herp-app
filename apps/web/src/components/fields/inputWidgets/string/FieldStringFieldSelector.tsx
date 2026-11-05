import type { IEntity, IField, IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { MenuItem, TextField } from '@mui/material';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useFormField } from '../../../forms/formContext/FormContext';
import { useT } from '../../../translation/Translation';
import { isFieldInputDisabled } from '../../FieldUtils';
import useConfiguration from '../../../../utils/useConfiguration';
import { getHid, isHidOrTempId } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';

/**
 * @file System-only input widget that picks a field key of a referenced entity.
 */

interface IFieldSelectorConfiguration extends IValues {
    /** The sibling field (in the same document) that holds the entity reference
     *  whose fields are offered. Defaults to "entity". */
    entityField?: string;
    hideLabel?: boolean;
}

/**
 * System-only input widget: picks a field KEY of a referenced entity. Used in
 * the timeline plug-in config (parentReferenceField / datetimeField) so admins
 * choose from the entity's actual fields instead of typing a guessed key. Reads
 * the sibling entity reference from the form context and lists its field names.
 *
 * Not registered in the backend widget catalog (and flagged systemOnly), so it
 * never appears in the user-facing widget chooser.
 */
function FieldStringFieldSelector(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldSelectorConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, widget, formConfiguration } = props;
    const path = props.path ?? [];

    // `entityField` (widget config) names the field holding the entity reference.
    // Field state is keyed by the full path joined with "." (e.g.
    // "sources.plugins.0.entity"). A bare name is resolved as a SIBLING in the
    // same document; a dotted value is treated as an absolute path from the form
    // root — so the widget isn't tied to a literal "entity" sibling.
    const entityField = widget?.configuration?.entityField ?? 'entity';
    const entityPath = entityField.includes(".") ? entityField : [...path.slice(0, -1), entityField].join(".");
    const entityState = useFormField(entityPath);
    const entityHid = getHid(entityState?.value as IValues | string | undefined);

    const { data: entity } = useConfiguration<IEntity>(isHidOrTempId(entityHid) ? `/entities/${entityHid}` : undefined);
    const fieldNames = entity?.fields
        ? Object.entries(entity.fields).map(([key, f]) => ({ key, label: (f as IField)?.label || key }))
        : [];

    const disabled = isFieldInputDisabled(field, formConfiguration) || !isHidOrTempId(entityHid);

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldStringFieldSelector" />
        <TextField
            select
            id={getHid(field._hid)}
            label={widget?.configuration?.hideLabel ? null : t(field.label)}
            required={!field.optional}
            disabled={disabled}
            error={!!(errorShow && error)}
            helperText={
                errorShow && error ? t(error)
                    : !isHidOrTempId(entityHid) ? t("Select an entity first")
                        : field.description ? t(field.description) : ""
            }
            margin="normal"
            style={{ width: "100%" }}
            value={fieldNames.some(f => f.key === value) ? value : ""}
            onChange={(e) => { onChange(e.target.value || null, path); onBlur(e.target.value || null); }}
            onFocus={onFocus}
            InputProps={{
                endAdornment: <FieldFocusingUsers focusing={focusingUsers} />,
            }}
        >
            {fieldNames.map(f => (
                <MenuItem key={f.key} value={f.key}>{f.label} <em style={{ opacity: 0.6, marginLeft: 6 }}>({f.key})</em></MenuItem>
            ))}
            {fieldNames.length === 0 && <MenuItem value="" disabled>{t("No fields")}</MenuItem>}
        </TextField>
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldStringFieldSelector;
