import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { IField } from 'herp-types';

import { DesignerSave } from '../save/DesignerSave';
import { InputWidgetSelector, type WidgetTypeEntry } from './WidgetSelector';

vi.mock('../../../../components/translation/Translation', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    TranslationProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

vi.mock('../forms/WidgetPreview', () => ({
    default: () => <div data-testid="widget-preview">preview</div>,
}));

vi.mock('../../../../components/forms/Form', () => ({
    default: () => <div data-testid="settings-form">settings</div>,
}));

const FIELD: IField = {
    _hid: 'Field.123',
    type: 'field',
    fieldType: 'string',
    bundle: 'Bundle.test',
    name: 'title',
    label: 'Title',
} as IField;

const TYPES: WidgetTypeEntry[] = [
    { _hid: 'FieldWidgetType.text', name: 'text', label: 'Text input', widgetType: 'input', forFieldsOf: 'Field__string' },
    { _hid: 'FieldWidgetType.area', name: 'area', label: 'Textarea', widgetType: 'input', forFieldsOf: 'Field__string' },
];

function withProviders(node: React.ReactElement, onChange?: (changes: unknown[]) => void) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return (
        <QueryClientProvider client={client}>
            <DesignerSave dryRun onChange={onChange}>{node}</DesignerSave>
        </QueryClientProvider>
    );
}

describe('WidgetSelector', () => {
    it('renders the widget list inline (no button, no modal)', () => {
        render(withProviders(<InputWidgetSelector hid="Field.123" field={FIELD} widgetTypes={TYPES} />));
        expect(screen.getByText('Default')).toBeInTheDocument();
        expect(screen.getByText('Text input')).toBeInTheDocument();
        expect(screen.getByText('Textarea')).toBeInTheDocument();
    });

    it('clicking a widget type pushes inputWidget create + field update (live commit, no Confirm)', async () => {
        const onChange = vi.fn();
        render(withProviders(<InputWidgetSelector hid="Field.123" field={FIELD} widgetTypes={TYPES} />, onChange));

        fireEvent.click(screen.getByText('Textarea'));

        await Promise.resolve();
        const last = onChange.mock.calls.at(-1)?.[0] as Array<{ type: string; op: { kind: string } }>;
        const types = last?.map((c) => `${c.type}:${c.op.kind}`).sort();
        expect(types).toEqual(['field:update', 'inputWidget:create']);
    });

    it('shows "no widgets" message when widgetTypes is empty', () => {
        render(withProviders(<InputWidgetSelector hid="Field.123" field={FIELD} widgetTypes={[]} />));
        // Appears in both columns (left empty list + right empty preview state).
        expect(screen.getAllByText(/No widgets available for this field type/).length).toBeGreaterThan(0);
    });
});
