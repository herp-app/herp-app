import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { render, fireEvent } from '@testing-library/react';
import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import type { IFieldDateOnly, IFieldsInputWidgetProps, IFieldWidget, IFormState, IValues } from 'herp-types';

import FieldDateOnlyDefault, { toDateOnly, toLocalDate } from './FieldDateOnlyDefault';

vi.mock('../../../translation/Translation', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

vi.mock('../../../forms/fieldsLayer/FieldFocusingUsers', () => ({
    default: () => null,
}));

vi.mock('../../../forms/fieldsLayer/FieldEditedUsersDefault', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

type Props = IFieldsInputWidgetProps<string, IFieldDateOnly, IFieldWidget<IValues>>;

const FIELD = {
    _hid: 'Field.123',
    type: 'field',
    fieldType: 'dateOnly',
    bundle: 'Bundle.test',
    name: 'due',
    label: 'Due',
    optional: true,
} as unknown as IFieldDateOnly;

function renderWidget(value: string | null) {
    const onChange = vi.fn();
    const onBlur = vi.fn();
    const props: Props = {
        _hid: 'Field.123',
        id: 'Field.123',
        field: FIELD,
        value,
        initialValue: value,
        path: ['due'],
        schemaPath: ['due'],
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
    const view = render(
        <LocalizationProvider dateAdapter={AdapterDateFns}>
            <FieldDateOnlyDefault {...props} />
        </LocalizationProvider>,
    );
    const input = view.container.querySelector('input') as HTMLInputElement;
    return { ...view, input, onChange, onBlur, props };
}

describe('dateOnly helpers', () => {
    it('roundtrips a local day, including years below 100', () => {
        expect(toDateOnly(toLocalDate('2024-03-07') as Date)).toBe('2024-03-07');
        expect(toLocalDate('0024-01-01')?.getFullYear()).toBe(24);
        expect(toDateOnly(new Date(2024, 0, 1))).toBe('2024-01-01');
        expect(toLocalDate('')).toBeNull();
        expect(toLocalDate(null)).toBeNull();
    });

});

describe('FieldDateOnlyDefault', () => {
    it('renders the stored day in the local format', () => {
        const { input } = renderWidget('2024-03-07');
        expect(input.value).toBe('07.03.2024');
    });

    it('keeps a half-typed year (a valid short year for date-fns) in the input without touching the form', () => {
        const { input, onChange, onBlur } = renderWidget('2024-03-07');
        fireEvent.change(input, { target: { value: '07.03.202' } });
        expect(input.value).toBe('07.03.202');
        expect(onChange).not.toHaveBeenCalled();
        expect(onBlur).not.toHaveBeenCalled();
    });

    it('commits the day once the typed text is complete', () => {
        const { input, onChange, onBlur } = renderWidget('2024-03-07');
        fireEvent.change(input, { target: { value: '07.03.202' } });
        fireEvent.change(input, { target: { value: '07.03.2025' } });
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith('2025-03-07', ['due']);
        expect(onBlur).not.toHaveBeenCalled();
    });

    it('clears the form value when the text is deleted', () => {
        const { input, onChange } = renderWidget('2024-03-07');
        fireEvent.change(input, { target: { value: '' } });
        expect(input.value).toBe('');
        expect(onChange).toHaveBeenCalledWith(null, ['due']);
    });

    it('falls back to the stored day when leaving the field with a half-typed date', () => {
        const { input, onChange, onBlur } = renderWidget('2024-03-07');
        fireEvent.change(input, { target: { value: '07.03.202' } });
        fireEvent.blur(input);
        expect(input.value).toBe('07.03.2024');
        expect(onChange).not.toHaveBeenCalled();
        expect(onBlur).toHaveBeenCalledWith('2024-03-07');
    });
});
