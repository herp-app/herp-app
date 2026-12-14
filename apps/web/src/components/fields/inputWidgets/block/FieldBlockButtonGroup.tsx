import type { IFieldBlock, IFieldsInputWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import { useMemo } from 'react';
import { FormControl,  FormHelperText, Box } from '@mui/material';
import { ToggleGroup } from 'herp-ui';
import FieldsLayer from '../../../forms/fieldsLayer/FieldsLayer';
import T, { useT } from '../../../translation/Translation';
import FieldEditedUsers from '../../../forms/fieldsLayer/FieldEditedUsers';
import { applyBlockVariantInputWidgets } from './blockVariantOverrides';
import { isFieldInputDisabled } from '../../FieldUtils';

interface IFieldBlockButtonGroupConfiguration extends IValues {
    /** Per-variant input-widget override. See `blockVariantOverrides.ts`. */
    variants?: Array<{ element: string; widget: string }>;
}

type Props = IFieldsInputWidgetProps<string , IFieldBlock, IFieldWidget<IFieldBlockButtonGroupConfiguration>>;

/**
 * @file Block field input as a button group: one segment per variant of the block (kit ToggleGroup,
 * the variant's description as its tooltip), the chosen variant's fields below. A press on the
 * chosen segment keeps it (it no longer clears the choice like MUI's exclusive group did).
 */

export default function FieldBlockButtonGroup (props: Props) {
    const t = useT();
    const { field, path, errorShow, error, onChange, value, editedUsers, overrides, widget, formConfiguration} = props;
    const effectiveFields = useMemo(
        () => applyBlockVariantInputWidgets(field.fields, widget?.configuration?.variants),
        [field.fields, widget?.configuration?.variants],
    );
    const variantOptions = useMemo(
        () => Object.entries(field.fields)
            .filter(([fieldName]) => fieldName !== '_hid')
            .map(([fieldName, blockField]) => ({
                value: fieldName,
                label: t(blockField.label ?? fieldName),
                ...(blockField.description ? { tooltip: t(blockField.description) } : {}),
            })),
        [field.fields, t],
    );

    return <div>
            <FormControl fullWidth sx={{mt: 2, mb: 1}}>
                <Box sx={{display: "flex"}}>
                    <ToggleGroup<string>
                        options={variantOptions}
                        value={value ? value : ""}
                        disabled={isFieldInputDisabled(field, formConfiguration)}
                        onValueChange={onChange}
                        size="small"
                        aria-label={t(field.label ?? field.name)}
                    />
                    <FieldEditedUsers editors={editedUsers} />
                </Box>
            
                { errorShow && <FormHelperText error={!!error}>{error ? <T>{error}</T>  : field.description ? <T>{field.description}</T> : ""}</FormHelperText>}
            </FormControl>

            {value && effectiveFields[value] && <div>
                <FieldsLayer
                    schema={{[value]: effectiveFields[value]} as ISchema}
                    layoutElementId={field._hid}
                    path={path}
                    overrides={overrides}
                 />
            </div>}

    </div>;
}