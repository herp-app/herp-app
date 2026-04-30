import type { IField, IFieldWidget, ISchema, IValues } from 'herp-types';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import type { IFormOverrides } from '../../../../components/forms/FormInterfaces';
import { Box, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useMemo, useRef } from 'react';
import Form from '../../../../components/forms/Form';
import T from '../../../../components/translation/Translation';
import generateTemporaryHid from '../../../../utils/generateTemporaryHid';
import { get } from 'lodash';
import { useElementPlacerDispatch, useElementPlacerState } from '../element-placer';
import { DisplayWidgetChooser, WidgetChooserOuterFieldContext, WidgetChooserPreviewValueContext } from '../forms/WidgetChooser';
import { useDisplayPreviewValues } from './DisplayPreviewContext';
import type { FieldDefaultWidgetEdits } from './DisplayDesignerComponent';
import type { IDisplayDesignerElement } from './types';

type Props = {
    /** Pending edits to fields' `defaultDisplayWidget`, keyed by field _hid. */
    fieldDefaultWidgetEdits: FieldDefaultWidgetEdits;
    onEditFieldDefaultWidget: (fieldHid: string, widget: IFieldWidget | null) => void;
};

/** Right-sidebar editor for the currently selected placed field. Two choosers (mirrors Forms):
 *  - `defaultDisplayWidget` — reconfigures the FIELD's default widget. Persisted on save by
 *    POST/PUT `/fieldWidgets` then PUT `/fields/:hid`.
 *  - `widget` — per-placement override. Persisted on save in `slot.widget`.
 *  Both reuse the existing `DisplayWidgetChooser` via `WidgetChooserOuterFieldContext`. */
export default function DisplayElementEditPanel({ fieldDefaultWidgetEdits, onEditFieldDefaultWidget }: Props) {
    const { editElementId, elements } = useElementPlacerState();
    const dispatch = useElementPlacerDispatch();
    const actionRef = useRef<FormActionRef>(null);
    const previewValues = useDisplayPreviewValues();

    const element = elements.find(e => e.id === editElementId) as IDisplayDesignerElement | undefined;
    // Real value for the picked preview content's field (if any) — flows into WidgetPreview
    // as initial preview value so chooser previews aren't empty. `element.id` is the schema key.
    const previewValue = element && previewValues ? get(previewValues, element.id) : undefined;

    const schema: ISchema = useMemo(() => ({
        defaultDisplayWidget: {
            _hid: generateTemporaryHid('Field__reference'),
            type: 'field',
            fieldType: 'reference',
            name: 'defaultDisplayWidget',
            label: 'Default Display Widget',
            bundle: element?.field?.bundle ?? '',
            reference: { type: 'FieldWidget' },
            optional: true,
        } as any,
        widget: {
            _hid: generateTemporaryHid('Field__reference'),
            type: 'field',
            fieldType: 'reference',
            name: 'widget',
            label: 'Override Widget for this placement',
            bundle: element?.field?.bundle ?? '',
            reference: { type: 'FieldWidget' },
            optional: true,
        } as any,
    }), [element?.field?.bundle]);

    const overrides: IFormOverrides = useMemo(() => ({
        componentByPath: [
            [/^defaultDisplayWidget$/, DisplayWidgetChooser],
            [/^widget$/, DisplayWidgetChooser],
        ],
    }), []);

    if (!element) {
        return (
            <Box sx={{ p: 1, color: 'text.secondary' }}>
                <Typography variant="body2"><T>Element not found.</T></Typography>
            </Box>
        );
    }

    const fieldHid = element.field._hid.toString();
    // Effective default widget: pending edit (if any) overrides the field's persisted default.
    const effectiveDefault = fieldHid in fieldDefaultWidgetEdits
        ? fieldDefaultWidgetEdits[fieldHid]
        : (element.field.defaultDisplayWidget && typeof element.field.defaultDisplayWidget === 'object'
            ? element.field.defaultDisplayWidget as IFieldWidget
            : null);

    const values: IValues = {
        _hid: '',
        defaultDisplayWidget: effectiveDefault,
        widget: element.widget ?? null,
    };

    const handleChange = (changed: IValues) => {
        // defaultDisplayWidget — field-level
        const newDefault = changed.defaultDisplayWidget;
        const newDefaultObj = newDefault && typeof newDefault === 'object' ? newDefault as IFieldWidget : null;
        if (!sameWidget(newDefaultObj, effectiveDefault)) {
            onEditFieldDefaultWidget(fieldHid, newDefaultObj);
        }

        // widget — per-placement override
        const newPlacement = changed.widget;
        const newPlacementObj = newPlacement && typeof newPlacement === 'object' ? newPlacement as IFieldWidget : undefined;
        if (!sameWidget(newPlacementObj ?? null, element.widget ?? null)) {
            dispatch({
                type: 'PLACED_UPDATE',
                id: element.id,
                data: { widget: newPlacementObj } as Partial<IDisplayDesignerElement>,
            });
        }
    };

    return (
        <Box>
            <Box display="flex" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                <Typography variant="subtitle1">{element.field.label ?? element.field.name}</Typography>
                <IconButton size="small" onClick={() => dispatch({ type: 'CLOSE_EDIT_ELEMENT' })}>
                    <CloseIcon />
                </IconButton>
            </Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 1 }}>
                <T>Type</T>: {element.field.fieldType}
            </Typography>
            <WidgetChooserOuterFieldContext.Provider value={element.field as IField}>
                <WidgetChooserPreviewValueContext.Provider value={previewValue}>
                    <Form
                        hid="displayElementEdit"
                        name="displayElementEdit"
                        key={element.id}
                        schema={schema}
                        values={values}
                        actionRef={actionRef}
                        onChange={handleChange}
                        overrides={overrides}
                    />
                </WidgetChooserPreviewValueContext.Provider>
            </WidgetChooserOuterFieldContext.Provider>
        </Box>
    );
}

/** Identity by widget HID (when both have one) or strict equality. Lets us skip dispatching when
 *  the user reopens the form without changing anything (Form fires `onChange` on initial layout). */
function sameWidget(a: IFieldWidget | null | undefined, b: IFieldWidget | null | undefined): boolean {
    if (a === b) return true;
    if (!a || !b) return !a && !b;
    const aHid = a._hid?.toString();
    const bHid = b._hid?.toString();
    if (aHid && bHid) return aHid === bHid;
    return false;
}
