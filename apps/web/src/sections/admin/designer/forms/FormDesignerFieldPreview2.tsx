import type { IFormDesignerFieldConfiguration } from './FormDesigner2Context';
import type { IFieldBlock, IFieldDocument, IFieldMultiple, IFieldReference } from 'herp-types';
import { Box } from '@mui/material';
import { useState } from 'react';
import fieldInputWidgets, { getInputWidgetById } from '../../../../components/fields/inputWidgets';
import FieldReferenceUser from '../../../../components/fields/inputWidgets/reference/FieldReferenceUser';
import { capitalizeFirstLetter, getHid, isOfType } from '../../../../utils/helper';
import { useFormDesigner2Dispatch, useFormDesigner2State } from './FormDesigner2Context';
import { SYSTEM_FIELD_NAMES } from './FormDesignerSidbarExistingField';
import FieldDocumentDesignerWidget2 from './fieldDesignerWidgets/FieldDocumentDesignerWidget2';
import FieldBlockDesignerWidget2 from './fieldDesignerWidgets/FieldBlockDesignerWidget2';

type Props = {
    element: IFormDesignerFieldConfiguration;
};

export default function FormDesignerFieldPreview2({ element }: Props) {
    const dispatch = useFormDesigner2Dispatch();
    const { editFieldById } = useFormDesigner2State();

    const field = element.configuration;
    if (!field) return null;

    const isSelected = editFieldById === element.id;
    const isSystemField = SYSTEM_FIELD_NAMES.includes(field.name);

    const selectField = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (isSystemField) return;
        dispatch({ type: 'EDIT_FIELD', id: element.id });
    };

    return (
        <Box
            onClick={selectField}
            sx={{
                borderRadius: '3px',
                background: isSelected ? 'rgba(0,0,0,0.2)' : 'none',
                cursor: 'pointer',
            }}
        >
            {isOfType<IFormDesignerFieldConfiguration<IFieldDocument>>(
                { ...element, configuration: field },
                (e) => e.configuration.fieldType === 'document'
            ) && (
                <FieldDocumentDesignerWidget2 element={element as IFormDesignerFieldConfiguration<IFieldDocument>} />
            )}

            {isOfType<IFormDesignerFieldConfiguration<IFieldBlock>>(
                { ...element, configuration: field },
                (e) => e.configuration.fieldType === 'block'
            ) && (
                <FieldBlockDesignerWidget2 element={element as IFormDesignerFieldConfiguration<IFieldBlock>} />
            )}

            {!['document', 'block'].includes(field.fieldType) && (
                <WidgetSelector element={element} />
            )}
        </Box>
    );
}

function WidgetSelector({ element }: Props) {
    const [fieldValue, setFieldValue] = useState<unknown>();

    const field = element.configuration;
    if (!field) return null;

    const widget = field.defaultInputWidget;

    let InputWidgetComponent = fieldInputWidgets.FieldDefaultDefault;
    const widgetPrefix = 'Field';
    const fieldType = capitalizeFirstLetter(field.fieldType);

    if (fieldInputWidgets.hasOwnProperty(widgetPrefix + fieldType + 'Default')) {
        InputWidgetComponent = fieldInputWidgets[widgetPrefix + fieldType + 'Default'];
    }

    if (isOfType<IFieldReference>(field, 'fieldType', 'reference')) {
        if (field.reference.type === 'Content__system__users') {
            InputWidgetComponent = FieldReferenceUser;
        }
    }

    if (widget && widget.widgetType) {
        const widgetComponent = getInputWidgetById(getHid(widget.widgetType));
        if (widgetComponent) {
            InputWidgetComponent = widgetComponent;
        }
    }

    if (isOfType<IFieldMultiple>(field, 'items') && field.fieldType === 'multiple' && !field.items.defaultInputWidget) {
        const itemFieldType = capitalizeFirstLetter(field.items.fieldType);
        if (fieldInputWidgets.hasOwnProperty(widgetPrefix + fieldType + itemFieldType + 'Default')) {
            InputWidgetComponent = fieldInputWidgets[widgetPrefix + fieldType + itemFieldType + 'Default'];
        }
        if (isOfType<IFieldReference>(field.items, 'fieldType', 'reference')) {
            if (field.items.reference.type === 'Content__system__users') {
                InputWidgetComponent = FieldReferenceUser;
            }
        }
    }

    return (
        <InputWidgetComponent
            id={field.name}
            key={field.name}
            field={field}
            widget={widget}
            onChange={(value: unknown) => setFieldValue(value)}
            value={fieldValue}
            onBlur={() => {}}
            onFocus={() => {}}
            formConfiguration={{ mode: 'create' }}
        />
    );
}
