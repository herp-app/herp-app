import React, { forwardRef } from 'react';
import { FormControl,  FormHelperText, Box, ToggleButtonGroup, ToggleButton, Tooltip, ToggleButtonProps, TooltipProps } from '@mui/material';
import {  ISchema } from '../../ISchema';
import FieldsLayer from '../../../forms/fieldsLayer/FieldsLayer';
import { IFieldsInputWidgetProps, IFieldWidget } from "../../IFields";
import { IFieldBlock} from '../../types/IFieldBlock';
import T, { t } from '../../../translation/Translation';
import { IValues } from '../../../../app/IApp';
import FieldEditedUsers from '../../../forms/fieldsLayer/FieldEditedUsers';

interface IFieldBlockButtonGroupConfiguration extends IValues {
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
    const { field, path, errorShow, error, onChange, value, editedUsers, overrides} = props;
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
                        exclusive
                        onChange={changeSelectedBlock}
                        size="small"
                    >
                        {Object.entries(field.fields).map(([fieldName, blockField]) => (
                            <TooltipToggleButton key={fieldName} value={fieldName} TooltipProps={{title: blockField.description ? t(blockField.description) : ""}}>
                                    <T>{blockField.label}</T>
                            </TooltipToggleButton>
                        ))}
                    </ToggleButtonGroup>
                    <FieldEditedUsers editors={editedUsers} />
                </Box>
            
                { errorShow && <FormHelperText error={!!error}>{error ? <T>{error}</T>  : field.description ? <T>{field.description}</T> : ""}</FormHelperText>}
            </FormControl>

            {value && field.fields[value] && <div>
                <FieldsLayer 
                    schema={{[value]: field.fields[value]} as ISchema} 
                    layoutElementId={field._hid} 
                    path={path}
                    overrides={overrides}
                 />
            </div>}

    </div>;
}