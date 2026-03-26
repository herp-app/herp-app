import type { IValues } from 'herp-types';
import React, { useMemo, useState } from 'react';
import { getUntrackedObject } from 'react-tracked';
import { Typography } from '@mui/material';
import { getHid } from '../../../../utils/helper';
import T, { TranslationProvider } from '../../../../components/translation/Translation';
import { getInputWidgetById } from '../../../../components/fields/inputWidgets';
import { getDisplayWidgetById } from '../../../../components/fields/displayWidgets';
import MultipleFieldPreview from '../../../../components/fields/MultipleFieldPreview';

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

export default function WidgetPreview({ widgetType, fieldToEdit, itemsConfiguration, configuration }: {
    widgetType: WidgetTypeEntry;
    fieldToEdit?: IValues;
    itemsConfiguration?: IValues;
    configuration: IValues;
}) {
    const [previewValue, setPreviewValue] = useState<unknown>(null);

    // Use exampleConfiguration as fallback when configuration is empty
    const effectiveConfiguration = useMemo(() => {
        if (configuration && Object.keys(configuration).length > 0) return configuration;
        return widgetType.exampleConfiguration ?? {};
    }, [configuration, widgetType.exampleConfiguration]);

    const mockWidget = useMemo(() => ({
        _hid: 'preview-widget',
        type: 'fieldWidget' as const,
        bundle: '',
        name: widgetType.name,
        label: widgetType.label,
        widgetType: widgetType._hid,
        configuration: effectiveConfiguration,
    }), [effectiveConfiguration, widgetType]);

    const resetKey = getHid(widgetType._hid) + JSON.stringify(configuration);

    // For combined multiple widgets, use the shared MultipleFieldPreview
    if (fieldToEdit?.fieldType === 'multiple' && itemsConfiguration && widgetType.multiple) {
        const untrackedField = getUntrackedObject(fieldToEdit) ?? fieldToEdit;
        const untrackedItems = getUntrackedObject(itemsConfiguration) ?? itemsConfiguration;
        return (
            <TranslationProvider enabled={false}>
                <PreviewErrorBoundary resetKey={resetKey}>
                    <MultipleFieldPreview
                        field={untrackedField as any}
                        itemsField={untrackedItems as any}
                        widget={mockWidget}
                    />
                </PreviewErrorBoundary>
            </TranslationProvider>
        );
    }

    // Standard (non-multiple) widget preview
    const mockField = fieldToEdit
        ? { ...fieldToEdit }
        : {
            _hid: 'preview',
            type: 'field' as const,
            bundle: '',
            name: 'preview',
            fieldType: 'string' as const,
            label: 'Preview Field',
            description: '',
            optional: true,
        };

    const WidgetComponent = widgetType.widgetType === 'input'
        ? getInputWidgetById(getHid(widgetType._hid))
        : getDisplayWidgetById(getHid(widgetType._hid));

    if (!WidgetComponent) {
        return (
            <Typography variant="body2" sx={{ color: 'text.secondary', fontStyle: 'italic' }}>
                <T>Preview not available</T>
            </Typography>
        );
    }

    return (
        <TranslationProvider enabled={false}>
            <PreviewErrorBoundary resetKey={resetKey}>
                <WidgetComponent
                    id="preview"
                    field={mockField}
                    value={previewValue}
                    initialValue={null}
                    path={['preview']}
                    onChange={setPreviewValue}
                    onBlur={() => {}}
                    onFocus={() => {}}
                    formConfiguration={{ mode: 'create' }}
                    widget={mockWidget}
                />
            </PreviewErrorBoundary>
        </TranslationProvider>
    );
}

export type { WidgetTypeEntry };
