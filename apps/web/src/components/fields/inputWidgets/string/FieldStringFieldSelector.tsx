import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { MenuItem, TextField } from '@mui/material';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { isFieldInputDisabled } from '../../FieldUtils';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useEntityFieldOptions from './useEntityFieldOptions';

/**
 * @file Input widget that picks a field key of a referenced entity, instead of typing it. The
 * entity comes from a reference field of the same form (see entityPathOf). The widget option
 * `fieldTypes` narrows the list to fields of the named types.
 */

interface IFieldSelectorConfiguration extends IValues {
    /** The sibling field (in the same document) that holds the entity reference
     *  whose fields are offered. Defaults to "entity". */
    entityField?: string;
    /** Only fields of these types are offered. Every field when empty. */
    fieldTypes?: string[];
    hideLabel?: boolean;
}

/**
 * Input widget: picks a field KEY of a referenced entity. Used in the timeline
 * plug-in config (parentReferenceField / datetimeField) and by apps that name
 * fields of an entity in their records (the gateway's endpoint fields), so admins
 * choose from the entity's actual fields instead of typing a guessed key.
 */
function FieldStringFieldSelector(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldSelectorConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onFocus, onBlur, error, errorShow, focusingUsers, editedUsers, widget, formConfiguration } = props;
    const path = props.path ?? [];

    // `entityField` (widget config) names the field holding the entity reference.
    // Field state is keyed by the full path joined with "." (e.g.
    // "sources.plugins.0.entity"). A bare name is resolved as a SIBLING in the
    // same document; "/name" or a dotted value is an absolute path from the form
    // root — so the widget isn't tied to a literal "entity" sibling (entityPathOf).
    const entityField = widget?.configuration?.entityField ?? 'entity';
    const { options: fieldNames, hasEntity } = useEntityFieldOptions(entityField, path, widget?.configuration?.fieldTypes);

    const disabled = isFieldInputDisabled(field, formConfiguration) || !hasEntity;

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
                    : !hasEntity ? t("Select an entity first")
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
