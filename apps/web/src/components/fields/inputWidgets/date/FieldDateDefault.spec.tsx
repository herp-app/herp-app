import type { IFieldDate, IFieldsInputWidgetProps, IFieldWidget, IFormState, IValues } from 'herp-types';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

/**
 * @file Specs of the date input: a picked day keeps the stored time of day, a new value and every
 * value in a search form start at 00:00 local time; the field's prefix and suffix show beside the
 * picker, as in the other inputs.
 */

vi.mock('../../../translation/Translation', () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));
vi.mock('../../../forms/fieldsLayer/FieldFocusingUsers', () => ({ default: () => null }));
vi.mock('../../../forms/fieldsLayer/FieldEditedUsersDefault', () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const { default: FieldDateDefault } = await import('./FieldDateDefault');

type Props = IFieldsInputWidgetProps<Date, IFieldDate, IFieldWidget<IValues>>;

const FIELD = {
    _hid: 'Field__date.6afe9fd3284639ff10f01877', type: 'field', fieldType: 'date', bundle: 'b',
    name: 'due', label: 'Due', optional: true,
} as unknown as IFieldDate;

function renderWidget(value: Date | null, options: { mode?: 'edit' | 'create' | 'search'; field?: IFieldDate } = {}) {
    const onChange = vi.fn();
    const props = {
        field: options.field ?? FIELD, value, path: ['due'], schemaPath: ['due'],
        onChange, onBlur: vi.fn(), onFocus: () => undefined,
        widget: { _hid: 'FieldWidget.1', configuration: {} },
        formConfiguration: { mode: options.mode ?? 'edit' } as IFormState['formConfiguration'],
        error: null, errorShow: false,
    } as unknown as Props;
    const view = render(<FieldDateDefault {...props} />);
    const segments = () => Array.from(view.container.querySelectorAll<HTMLElement>('[role=spinbutton]'));
    return { ...view, segments, onChange };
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

/** The date of the last change. */
function lastDate(onChange: ReturnType<typeof vi.fn>): Date {
    const date = onChange.mock.calls.at(-1)?.[0];
    if (!(date instanceof Date)) throw new Error('no date was handed to the form');
    return date;
}

afterEach(() => cleanup());

describe('FieldDateDefault', () => {
    it('keeps the stored time of day when another day is picked', async () => {
        const { segments, onChange } = renderWidget(new Date(2024, 2, 7, 14, 30));
        await type(segments()[2], '\b\b\b\b2025');
        const date = lastDate(onChange);
        expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes()]).toEqual([2025, 2, 7, 14, 30]);
    });

    it('starts at 00:00 in a search form', async () => {
        const { segments, onChange } = renderWidget(new Date(2024, 2, 7, 14, 30), { mode: 'search' });
        await type(segments()[2], '\b\b\b\b2025');
        const date = lastDate(onChange);
        expect([date.getFullYear(), date.getHours(), date.getMinutes()]).toEqual([2025, 0, 0]);
    });

    it('starts a new value at 00:00', async () => {
        const { segments, onChange } = renderWidget(null);
        await type(segments()[0], '07');
        await type(document.activeElement as HTMLElement, '03');
        await type(document.activeElement as HTMLElement, '2025');
        const date = lastDate(onChange);
        expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes()]).toEqual([2025, 2, 7, 0, 0]);
    });

    it('shows the prefix and the suffix of the field', () => {
        const field = { ...FIELD, options: { prefix: 'from', suffix: 'CW' } } as unknown as IFieldDate;
        renderWidget(null, { field });
        expect(screen.getByText('from')).toBeTruthy();
        expect(screen.getByText('CW')).toBeTruthy();
    });
});
