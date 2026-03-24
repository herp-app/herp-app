import type { IField, IFieldMultiple, IFieldWidget, IValues } from 'herp-types';
import { useRef, useMemo } from 'react';
import { getUntrackedObject } from 'react-tracked';
import { FormProvider, useFormState } from '../forms/formContext/FormContext';
import { useUserState } from '../user/UserContext';
import fieldInputWidgets, { getInputWidgetById } from './inputWidgets';
import { capitalizeFirstLetter, getHid } from '../../utils/helper';

interface MultipleFieldPreviewProps {
    /** The multiple field configuration (may be a tracked proxy). */
    field: IFieldMultiple;
    /** The items child field configuration (may be a tracked proxy). */
    itemsField: IField;
    /** Optional widget override (from designer state or widget chooser). */
    widget?: IFieldWidget | IValues | null;
}

/**
 * Generic interactive preview for a multiple field with its items child.
 * Handles:
 * - Untracking react-tracked proxies (with stable references)
 * - Wrapping in FormProvider with proper schema
 * - Resolving the correct combined widget component
 * - Reading values from renderedFields
 *
 * Use in both the canvas designer preview and the widget chooser dialog.
 */
export default function MultipleFieldPreview({ field, itemsField, widget }: MultipleFieldPreviewProps) {
    const { user: trackedUser } = useUserState();
    const user = getUntrackedObject(trackedUser) ?? trackedUser;

    const untrackedField = getUntrackedObject(field) ?? field;
    const untrackedItems = getUntrackedObject(itemsField) ?? itemsField;

    // Stabilize references: only update when content actually changes.
    // This prevents FormProvider from remounting when proxy references change
    // but the underlying data is the same (which destroys DOM and causes
    // "Node.removeChild" errors with MUI portals).
    const fieldRef = useRef(untrackedField);
    const itemsRef = useRef(untrackedItems);
    const fieldJson = JSON.stringify(untrackedField);
    const itemsJson = JSON.stringify(untrackedItems);
    const prevFieldJson = useRef(fieldJson);
    const prevItemsJson = useRef(itemsJson);

    if (prevFieldJson.current !== fieldJson) {
        prevFieldJson.current = fieldJson;
        fieldRef.current = untrackedField;
    }
    if (prevItemsJson.current !== itemsJson) {
        prevItemsJson.current = itemsJson;
        itemsRef.current = untrackedItems;
    }

    const combinedField = useMemo<IFieldMultiple>(
        () => ({ ...fieldRef.current, items: itemsRef.current }),
        [fieldRef.current, itemsRef.current],
    );

    const schema = useMemo(() => ({
        [combinedField.name]: combinedField,
    }), [combinedField]);

    const widgetTypeHid = widget && typeof widget === 'object' && 'widgetType' in widget
        ? getHid(widget.widgetType) : null;

    const InputWidgetComponent = useMemo(() => {
        // Check explicit widget override first
        if (widgetTypeHid) {
            const comp = getInputWidgetById(widgetTypeHid);
            if (comp) return comp;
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
            values={{}}
            user={user}
            formConfiguration={{ mode: 'create' }}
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
    const formState = useFormState();
    const fieldPath = combinedField.name;

    const fieldValue = useMemo(() => {
        const prefix = fieldPath + '.';
        const entries = Object.entries(formState.renderedFields)
            .filter(([key]) => key.startsWith(prefix) && /\.\d+$/.test(key))
            .sort(([a], [b]) => {
                const ai = parseInt(a.split('.').pop()!);
                const bi = parseInt(b.split('.').pop()!);
                return ai - bi;
            });
        if (entries.length === 0) return undefined;
        return entries.map(([, field]) => field.value);
    }, [formState.renderedFields, fieldPath]);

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
            formConfiguration={{ mode: 'create' }}
        />
    );
}
