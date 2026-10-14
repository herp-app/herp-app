import type { IFieldBlock, IFieldsInputWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import type { ToggleButtonProps, TooltipProps } from '@mui/material';
import React, { forwardRef, useMemo } from 'react';
import { FormControl,  FormHelperText, Box, ToggleButtonGroup, ToggleButton, Tooltip } from '@mui/material';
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

type TooltipToggleButtonProps = ToggleButtonProps & {
    TooltipProps: Omit<TooltipProps, 'children'>;
  };
  
  // Catch props and forward to ToggleButton
  const TooltipToggleButton: (props: TooltipToggleButtonProps) => any = forwardRef(
    ({ TooltipProps, ...props }, ref) => {
      return (
        <Tooltip {...TooltipProps}>
          <ToggleButton ref={ref} {...props} />
        </Tooltip>
      );
    }
  );

export default function FieldBlockButtonGroup (props: Props) {
    const t = useT();
    const { field, path, errorShow, error, onChange, value, editedUsers, overrides, widget, formConfiguration} = props;
    const effectiveFields = useMemo(
        () => applyBlockVariantInputWidgets(field.fields, widget?.configuration?.variants),
        [field.fields, widget?.configuration?.variants],
    );
    const changeSelectedBlock = (event: React.MouseEvent<HTMLElement, MouseEvent>, value: any) => {
        const selectedField = value;
        onChange(selectedField);
    }

    return <div>
            <FormControl fullWidth sx={{mt: 2, mb: 1}}>
                <Box sx={{display: "flex"}}>
                    <ToggleButtonGroup
                        color="primary"
                        value={value ? value : ""}
                        disabled={isFieldInputDisabled(field, formConfiguration)}
                        exclusive
                        onChange={changeSelectedBlock}
                        size="small"
                    >
                        {Object.entries(field.fields)
                            .filter(([fieldName]) => fieldName !== '_hid')
                            .map(([fieldName, blockField]) => (
                                <TooltipToggleButton key={fieldName} value={fieldName} TooltipProps={{title: blockField.description ? t(blockField.description) : ""}}>
                                        <T>{blockField.label}</T>
                                </TooltipToggleButton>
                            ))}
                    </ToggleButtonGroup>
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