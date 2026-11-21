import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { act, render } from '@testing-library/react';
import type { IFieldDateOnly, IFieldsInputWidgetProps, IFieldWidget, IFormState, IValues } from 'herp-types';

import FieldDateOnlyDefault, { toDateOnly, toLocalDate } from './FieldDateOnlyDefault';

/**
 * @file Specs of the date-only input: the day helpers round-trip a local day, and the widget shows
 * the stored day in its segments, keeps a half-typed date to itself, commits the day once the year
 * is complete, clears the value when every segment is deleted, and shows the stored day again on
 * leaving the field with a half-typed date.
 */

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
    const view = render(<>
        <FieldDateOnlyDefault {...props} />
        <button type="button">next</button>
    </>);
    const segments = () => Array.from(view.container.querySelectorAll<HTMLElement>('[role=spinbutton]'));
    return { ...view, segments, onChange, onBlur, props };
}

/** Types into a date segment; "\b" is a Backspace. */
async function type(segment: HTMLElement | undefined, text: string) {
    if (!segment) throw new Error('no segment');
    await act(async () => { segment.focus(); });
    for (const key of text) {
        await act(async () => {
            if (key === '\b') {
                segment.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
                segment.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true }));
                return;
            }
            segment.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            segment.dispatchEvent(new InputEvent('beforeinput', { data: key, inputType: 'insertText', bubbles: true, cancelable: true }));
        });
    }
}

async function leave(container: HTMLElement) {
    await act(async () => {
        Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'next')?.focus();
    });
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
    it('renders the stored day in the segments', () => {
        const { segments } = renderWidget('2024-03-07');
        expect(segments().map((segment) => segment.textContent)).toEqual(['07', '03', '2024']);
    });

    it('keeps a half-typed year in the field without touching the form', async () => {
        const { segments, onChange, onBlur } = renderWidget('2024-03-07');
        await type(segments()[2], '\b\b\b\b202');
        expect(segments()[2]?.textContent).toBe('202');
        expect(onChange).not.toHaveBeenCalled();
        expect(onBlur).not.toHaveBeenCalled();
    });

    it('commits the day once the year is complete', async () => {
        const { segments, onChange } = renderWidget('2024-03-07');
        await type(segments()[2], '\b\b\b\b2025');
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith('2025-03-07', ['due']);
    });

    it('clears the form value when every segment is deleted', async () => {
        const { segments, onChange } = renderWidget('2024-03-07');
        await type(segments()[2], '');
        // Backspace in an empty segment moves to the one before: always type where the focus is.
        for (let i = 0; i < 12; i++) {
            await type(document.activeElement as HTMLElement, '\b');
        }
        expect(onChange).toHaveBeenCalledWith(null, ['due']);
    });

    it('shows the stored day again when leaving the field with a half-typed date', async () => {
        const { container, segments, onChange, onBlur } = renderWidget('2024-03-07');
        await type(segments()[2], '\b\b\b\b202');
        await leave(container);
        expect(segments().map((segment) => segment.textContent)).toEqual(['07', '03', '2024']);
        expect(onChange).not.toHaveBeenCalled();
        expect(onBlur).toHaveBeenCalledWith('2024-03-07');
    });
});
