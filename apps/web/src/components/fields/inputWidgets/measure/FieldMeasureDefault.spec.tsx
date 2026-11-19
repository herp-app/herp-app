import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react';
import type { IFieldEnumeration, IFieldMeasure, IFieldsInputWidgetProps, IFieldWidget, IFormState, IMeasureValue, IValues } from 'herp-types';

import FieldMeasureDefault from './FieldMeasureDefault';

/**
 * @file Specs of the measure input widget: amounts and arithmetic expressions commit as numbers with
 * their unit, and switching the unit in the herp-ui unit menu converts the amount.
 */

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

const itemText = vi.hoisted(() => vi.fn((_field: unknown, key: string) => key));
vi.mock('../../enumerationItemText', () => ({ enumerationItemText: itemText }));

type MeasureField = IFieldMeasure & { fields?: { unit?: IFieldEnumeration } };
type Props = IFieldsInputWidgetProps<IMeasureValue, MeasureField, IFieldWidget<IValues>>;

const UNIT_FIELD = {
    _hid: 'Field.unit',
    type: 'field',
    fieldType: 'enumeration',
    name: 'unit',
    label: 'Unit',
    items: { h: 'Hour', min: 'Minute' },
    itemsMeta: { h: { symbol: 'h', factor: 3600 }, min: { symbol: 'min', factor: 60 } },
} as unknown as IFieldEnumeration;

const FIELD = {
    _hid: 'Field.123',
    type: 'field',
    fieldType: 'measure',
    bundle: 'Bundle.test',
    name: 'duration',
    label: 'Duration',
    optional: true,
    options: { normalizeTo: 'h' },
    fields: { unit: UNIT_FIELD },
} as unknown as MeasureField;

function renderWidget(value: IMeasureValue | null) {
    const onChange = vi.fn();
    const onBlur = vi.fn();
    const props: Props = {
        _hid: 'Field.123',
        id: 'Field.123',
        field: FIELD,
        value,
        initialValue: value,
        path: ['duration'],
        schemaPath: ['duration'],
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
    const view = render(<FieldMeasureDefault {...props} />);
    const input = view.container.querySelector('input[type="text"], input:not([type])') as HTMLInputElement;
    return { ...view, input, onChange, onBlur, props };
}

describe('FieldMeasureDefault', () => {
    beforeEach(() => { i18n.decimalSeparator = '.'; });

    it('renders the stored amount and unit', () => {
        const { input } = renderWidget({ amount: 1.5, unit: 'h' });
        expect(input.value).toBe('1.5');
    });

    it('commits a plain number live while typing', () => {
        const { input, onChange, onBlur } = renderWidget({ amount: 1, unit: 'h' });
        fireEvent.change(input, { target: { value: '12' } });
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith({ amount: 12, unit: 'h' }, ['duration']);
        expect(onBlur).not.toHaveBeenCalled();
    });

    it('holds an expression while typing and resolves it on blur', () => {
        const { input, onChange, onBlur } = renderWidget({ amount: 1, unit: 'h' });
        fireEvent.change(input, { target: { value: '10+2' } });
        expect(input.value).toBe('10+2');
        expect(onChange).not.toHaveBeenCalled();
        fireEvent.blur(input);
        expect(input.value).toBe('12');
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith({ amount: 12, unit: 'h' }, ['duration']);
        expect(onBlur).toHaveBeenCalledWith({ amount: 12, unit: 'h' });
    });

    it('evaluates division and parentheses', () => {
        const { input, onChange } = renderWidget({ amount: 1, unit: 'h' });
        fireEvent.change(input, { target: { value: '30/2' } });
        fireEvent.blur(input);
        expect(input.value).toBe('15');
        expect(onChange).toHaveBeenLastCalledWith({ amount: 15, unit: 'h' }, ['duration']);
        fireEvent.change(input, { target: { value: '(10+2)/4' } });
        fireEvent.blur(input);
        expect(input.value).toBe('3');
        expect(onChange).toHaveBeenLastCalledWith({ amount: 3, unit: 'h' }, ['duration']);
    });

    it('resolves an expression on Enter without leaving the field', () => {
        const { input, onChange, onBlur } = renderWidget({ amount: 1, unit: 'h' });
        fireEvent.change(input, { target: { value: '2*3' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(input.value).toBe('6');
        expect(onChange).toHaveBeenCalledWith({ amount: 6, unit: 'h' }, ['duration']);
        expect(onBlur).not.toHaveBeenCalled();
    });

    it('uses the translated decimal separator', () => {
        i18n.decimalSeparator = ',';
        const { input, onChange } = renderWidget({ amount: 1.5, unit: 'h' });
        expect(input.value).toBe('1,5');
        fireEvent.change(input, { target: { value: '2,5' } });
        expect(onChange).toHaveBeenLastCalledWith({ amount: 2.5, unit: 'h' }, ['duration']);
        fireEvent.change(input, { target: { value: '10,5*2' } });
        fireEvent.blur(input);
        expect(input.value).toBe('21');
        expect(onChange).toHaveBeenLastCalledWith({ amount: 21, unit: 'h' }, ['duration']);
    });

    it('keeps an invalid expression in the input and never writes NaN', () => {
        const { input, onChange, onBlur } = renderWidget({ amount: 1, unit: 'h' });
        fireEvent.change(input, { target: { value: '10+' } });
        expect(onChange).not.toHaveBeenCalled();
        fireEvent.blur(input);
        expect(input.value).toBe('10+');
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith({ unit: 'h' }, ['duration']);
        expect(onBlur).toHaveBeenCalledWith({ unit: 'h' });
    });

    it('clears the amount when the text is deleted', () => {
        const { input, onChange } = renderWidget({ amount: 1, unit: 'h' });
        fireEvent.change(input, { target: { value: '' } });
        expect(onChange).toHaveBeenCalledWith({ unit: 'h' }, ['duration']);
    });

    it('converts the evaluated amount when the unit is switched', () => {
        const { input, onChange } = renderWidget({ amount: 1, unit: 'h' });
        fireEvent.change(input, { target: { value: '1+1' } });
        expect(onChange).not.toHaveBeenCalled();
        // The unit button opens the herp-ui Menu of the units.
        fireEvent.click(screen.getByRole('button', { name: 'Unit' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'min' }));
        expect(input.value).toBe('120');
        expect(onChange).toHaveBeenLastCalledWith({ amount: 120, unit: 'min' }, ['duration']);
    });

    it('names the units in its menu with their translated symbols, as the field shows them', () => {
        renderWidget({ amount: 1, unit: 'h' });
        fireEvent.click(screen.getByRole('button', { name: 'Unit' }));
        expect(itemText).toHaveBeenCalledWith(UNIT_FIELD, 'min', expect.any(Function), { translateSymbol: true });
    });
});
