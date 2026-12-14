import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { render, fireEvent } from '@testing-library/react';
import type { IFieldPercentage, IFieldsInputWidgetProps, IFieldWidget, IFormState, IValues } from 'herp-types';

import FieldPercentageDefault from './FieldPercentageDefault';
import { FieldPresentationScope } from '../../fieldPresentation';

// The decimal separator comes from the translation; tests switch it per case.
const i18n = vi.hoisted(() => ({ decimalSeparator: '.' }));

vi.mock('../../../translation/Translation', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => (input === 'decimalSeparator' ? i18n.decimalSeparator : input),
}));

vi.mock('../../../forms/fieldsLayer/FieldEditedUsersDefault', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

type Props = IFieldsInputWidgetProps<number, IFieldPercentage, IFieldWidget<IValues>>;

const FIELD = {
    _hid: 'Field.123',
    type: 'field',
    fieldType: 'percentage',
    bundle: 'Bundle.test',
    name: 'discount',
    label: 'Discount',
    optional: true,
} as unknown as IFieldPercentage;

function renderWidget(value: number | null, options: { externalLabel?: boolean } = {}) {
    const onChange = vi.fn();
    const onBlur = vi.fn();
    const props: Props = {
        _hid: 'Field.123',
        id: 'Field.123',
        field: FIELD,
        value,
        initialValue: value,
        path: ['discount'],
        schemaPath: ['discount'],
        onChange,
        onBlur,
        onFocus: () => undefined,
        widget: { _hid: 'FieldWidget.1', configuration: {} } as unknown as IFieldWidget<IValues>,
        formConfiguration: { mode: 'edit' } as IFormState['formConfiguration'],
        touched: false,
        changed: false,
        excluded: false,
        edits: [],
        focus: [],
        error: null,
        errorShow: false,
    };
    const widget = <FieldPercentageDefault {...props} />;
    const view = render(options.externalLabel
        ? <FieldPresentationScope labelPlacement="left" externalLabel>{widget}</FieldPresentationScope>
        : widget);
    const input = view.container.querySelector('input') as HTMLInputElement;
    return { ...view, input, onChange, onBlur, props };
}

describe('FieldPercentageDefault', () => {
    beforeEach(() => { i18n.decimalSeparator = '.'; });

    it('renders the stored fraction as percent', () => {
        const { input } = renderWidget(0.19);
        expect(input.value).toBe('19');
    });

    it('commits a plain number live as a fraction', () => {
        const { input, onChange, onBlur } = renderWidget(null);
        fireEvent.change(input, { target: { value: '19' } });
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith(0.19, ['discount']);
        expect(onBlur).not.toHaveBeenCalled();
    });

    it('holds an expression while typing and resolves it on blur', () => {
        const { input, onChange, onBlur } = renderWidget(null);
        fireEvent.change(input, { target: { value: '10+2' } });
        expect(input.value).toBe('10+2');
        expect(onChange).not.toHaveBeenCalled();
        fireEvent.blur(input);
        expect(input.value).toBe('12');
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith(0.12, ['discount']);
        expect(onBlur).toHaveBeenCalledWith(0.12);
    });

    it('evaluates division and parentheses', () => {
        const { input, onChange } = renderWidget(null);
        fireEvent.change(input, { target: { value: '30/2' } });
        fireEvent.blur(input);
        expect(input.value).toBe('15');
        expect(onChange).toHaveBeenLastCalledWith(0.15, ['discount']);
        fireEvent.change(input, { target: { value: '(10+2)/4' } });
        fireEvent.blur(input);
        expect(input.value).toBe('3');
        expect(onChange).toHaveBeenLastCalledWith(0.03, ['discount']);
    });

    it('resolves an expression on Enter without leaving the field', () => {
        const { input, onChange, onBlur } = renderWidget(null);
        fireEvent.change(input, { target: { value: '2*3' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(input.value).toBe('6');
        expect(onChange).toHaveBeenCalledWith(0.06, ['discount']);
        expect(onBlur).not.toHaveBeenCalled();
    });

    it('uses the translated decimal separator', () => {
        i18n.decimalSeparator = ',';
        const { input, onChange } = renderWidget(0.125);
        expect(input.value).toBe('12,5');
        fireEvent.change(input, { target: { value: '2,5' } });
        expect(onChange).toHaveBeenLastCalledWith(0.025, ['discount']);
        fireEvent.change(input, { target: { value: '10,5*2' } });
        fireEvent.blur(input);
        expect(input.value).toBe('21');
        expect(onChange).toHaveBeenLastCalledWith(0.21, ['discount']);
    });

    it('keeps an invalid expression in the input and never writes NaN', () => {
        const { input, onChange, onBlur } = renderWidget(0.19);
        fireEvent.change(input, { target: { value: 'abc' } });
        expect(onChange).not.toHaveBeenCalled();
        fireEvent.blur(input);
        expect(input.value).toBe('abc');
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith(null, ['discount']);
        expect(onBlur).toHaveBeenCalledWith(undefined);
    });

    it('clears the value when the text is deleted', () => {
        const { input, onChange } = renderWidget(0.19);
        fireEvent.change(input, { target: { value: '' } });
        expect(onChange).toHaveBeenCalledWith(null, ['discount']);
    });

    it('can drop its own label for a left label row', () => {
        expect(FieldPercentageDefault.labelPlacement).toBe('inherit');
    });

    it('shows its label above the input on its own', () => {
        const { container, input } = renderWidget(0.19);
        expect(container.textContent).toContain('Discount');
        expect(input.id).toBe('Field.123');
    });

    it('leaves the label to a left label row and keeps the percent sign', () => {
        const { container, input } = renderWidget(0.19, { externalLabel: true });
        // The row's <label htmlFor> names the input by the field hid.
        expect(input.id).toBe('Field.123');
        expect(container.textContent).not.toContain('Discount');
        expect(container.textContent).toContain('%');
    });
});
