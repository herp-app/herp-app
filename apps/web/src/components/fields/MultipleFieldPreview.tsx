import type { IField, IFieldMultiple, IFieldWidget, IValues } from 'herp-types';
import { useMemo } from 'react';
import { FormValidationModes } from 'herp-types';
import { FormProvider, useFormAllFields } from '../forms/formContext/FormContext';
import { useAtomValue } from 'jotai';
import { userAtom } from '../user/UserContext';
import fieldInputWidgets, { getInputWidgetById } from './inputWidgets';
import { getAppInputWidget } from './appWidgets/AppWidgetInput';
import { capitalizeFirstLetter, getHid } from '../../utils/helper';

interface MultipleFieldPreviewProps {
    field: IFieldMultiple;
    itemsField: IField;
    /** Optional widget override (from designer state or widget chooser). */
    widget?: IFieldWidget | IValues | null;
}

/**
 * Generic interactive preview for a multiple field with its items child.
 * Wraps in FormProvider with the merged schema and renders the appropriate widget.
 * Use in both the canvas designer preview and the widget chooser dialog.
 */
export default function MultipleFieldPreview({ field, itemsField, widget }: MultipleFieldPreviewProps) {
    const user = useAtomValue(userAtom);

    const combinedField = useMemo<IFieldMultiple>(
        () => ({ ...field, items: itemsField }),
        [field, itemsField],
    );

    const schema = useMemo(() => ({
        [combinedField.name]: combinedField,
    }), [combinedField]);

    const widgetTypeHid = widget && typeof widget === 'object' && 'widgetType' in widget
        ? getHid((widget as IFieldWidget).widgetType) : null;

    const InputWidgetComponent = useMemo(() => {
        // Check explicit widget override first
        if (widgetTypeHid) {
            return getInputWidgetById(widgetTypeHid) ?? getAppInputWidget(widgetTypeHid);
        }

        // Resolve combined widget: FieldMultiple{ItemType}Default
        const itemFieldType = capitalizeFirstLetter(combinedField.items.fieldType);
        const combinedKey = `FieldMultiple${itemFieldType}Default`;
        if (fieldInputWidgets.hasOwnProperty(combinedKey)) {
            return fieldInputWidgets[combinedKey];
        }

        return fieldInputWidgets.FieldMultipleDefault;
    }, [widgetTypeHid, combinedField.items.fieldType]);

    return (
        <FormProvider
            name="multiplePreview"
            _hid="multiplePreview"
            schema={schema}
            values={{ _hid: '' }}
            user={user}
            formConfiguration={{ mode: FormValidationModes.create }}
        >
            <MultipleFieldPreviewInner
                combinedField={combinedField}
                widget={widget}
                InputWidgetComponent={InputWidgetComponent}
            />
        </FormProvider>
    );
}

function MultipleFieldPreviewInner({ combinedField, widget, InputWidgetComponent }: {
    combinedField: IFieldMultiple;
    widget: any;
    InputWidgetComponent: any;
}) {
    const renderedFields = useFormAllFields();
    const fieldPath = combinedField.name;

    const fieldValue = useMemo(() => {
        const prefix = fieldPath + '.';
        const entries = Object.entries(renderedFields)
            .filter(([key]) => key.startsWith(prefix) && /\.\d+$/.test(key))
            .sort(([a], [b]) => {
                const ai = parseInt(a.split('.').pop()!);
                const bi = parseInt(b.split('.').pop()!);
                return ai - bi;
            });
        if (entries.length === 0) return undefined;
        return entries.map(([, field]) => field.value);
    }, [renderedFields, fieldPath]);

    return (
        <InputWidgetComponent
            id={combinedField.name}
            key={combinedField.name}
            field={combinedField}
            widget={widget}
            onChange={() => {}}
            value={fieldValue}
            path={[combinedField.name]}
            schemaPath={[combinedField.name]}
            onBlur={() => {}}
            onFocus={() => {}}
            formConfiguration={{ mode: FormValidationModes.create }}
        />
    );
}
