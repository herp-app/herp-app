import type { IField, ISchema, IValues } from 'herp-types';
import { FormValidationModes } from 'herp-types';
import React, { useMemo } from 'react';
import { Typography } from '@mui/material';
import T, { TranslationProvider } from '../../../../components/translation/Translation';
import Form from '../../../../components/forms/Form';

interface WidgetTypeEntry {
    _hid: string;
    name: string;
    label: string;
    description?: string;
    widgetType: 'input' | 'display';
    forFieldsOf: string;
    multiple?: boolean;
    configurationSchema?: any;
    exampleConfiguration?: IValues;
}

// ── Error Boundary for Preview ──────────────────────────────────────

class PreviewErrorBoundary extends React.Component<
    { children: React.ReactNode; resetKey: string },
    { error: string | null }
> {
    state = { error: null as string | null };

    static getDerivedStateFromError(error: Error) {
        return { error: error.message };
    }

    componentDidUpdate(prevProps: { resetKey: string }) {
        if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
            this.setState({ error: null });
        }
    }

    render() {
        if (this.state.error) {
            return (
                <Typography variant="body2" sx={{ color: 'text.secondary', fontStyle: 'italic' }}>
                    Preview not available — widget requires configuration
                </Typography>
            );
        }
        return this.props.children;
    }
}

// ── Widget Preview ──────────────────────────────────────────────────
//
// Renders the chosen widget by spinning up a real `<Form>` with a single-field
// schema; the form carries `defaultInputWidget` / `defaultDisplayWidget` set to
// the widget under test, so the regular FormProvider + FieldsLayer pipeline
// renders the widget the same way it would in production. This way widgets
// that depend on the form context (e.g. `formActions.addValueToMultiple` for
// the Tags input) work without preview-specific shims.

export default function WidgetPreview({ widgetType, fieldToEdit, configuration, initialPreviewValue }: {
    widgetType: WidgetTypeEntry;
    fieldToEdit?: IValues;
    /** Legacy prop, ignored — preserved for binary compatibility with old callers. */
    itemsConfiguration?: IValues;
    configuration: IValues;
    initialPreviewValue?: unknown;
}) {
    const effectiveConfiguration = useMemo(() => {
        if (configuration && Object.keys(configuration).length > 0) return configuration;
        return widgetType.exampleConfiguration ?? {};
    }, [configuration, widgetType.exampleConfiguration]);

    const widgetField: 'defaultInputWidget' | 'defaultDisplayWidget' =
        widgetType.widgetType === 'input' ? 'defaultInputWidget' : 'defaultDisplayWidget';

    const fieldName = 'preview';

    const previewField: IField = useMemo(() => {
        const baseField: IField = (fieldToEdit as unknown as IField | undefined) ?? ({
            _hid: 'preview',
            type: 'field',
            bundle: '',
            name: 'preview',
            fieldType: 'string',
            label: 'Preview Field',
            description: '',
            optional: true,
        } as IField);
        const widgetObj = {
            _hid: 'preview-widget',
            type: 'fieldWidget' as const,
            bundle: '',
            name: widgetType.name,
            label: widgetType.label,
            widgetType: widgetType._hid,
            configuration: effectiveConfiguration,
        };
        const next: IField = {
            ...baseField,
            _hid: 'preview',
            name: fieldName,
            [widgetField]: widgetObj,
        } as IField;
        // For multiple-fields the FieldsLayer (`Field.tsx`) overrides the
        // chosen widget with a hardcoded default-multi-handler whenever
        // `items.defaultInputWidget` is missing. Mirror our chosen widget
        // onto the items field so the override is skipped and the user's
        // selection actually renders.
        const maybeItems = (next as unknown as { fieldType?: string; items?: IField });
        if (maybeItems.fieldType === 'multiple' && maybeItems.items) {
            maybeItems.items = {
                ...maybeItems.items,
                [widgetField]: widgetObj,
            } as IField;
        }
        return next;
    }, [fieldToEdit, widgetType, effectiveConfiguration, widgetField]);

    const schema: ISchema = useMemo(() => ({ [fieldName]: previewField }), [previewField]);
    const initialValues: IValues = useMemo(
        () => ({ _hid: 'preview-values', [fieldName]: (initialPreviewValue ?? null) as unknown }) as unknown as IValues,
        [initialPreviewValue],
    );

    return (
        <TranslationProvider enabled={false}>
            <PreviewErrorBoundary resetKey={fieldName}>
                <Form
                    hid="widget-preview"
                    name="widget-preview"
                    schema={schema}
                    values={initialValues}
                    configuration={{ mode: FormValidationModes.create }}
                />
            </PreviewErrorBoundary>
        </TranslationProvider>
    );
}

export type { WidgetTypeEntry };

// Suppress unused-T-import warning when only TranslationProvider is read above.
void T;
