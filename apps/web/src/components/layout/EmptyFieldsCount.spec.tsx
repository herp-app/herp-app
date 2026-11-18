import type { ReactNode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { Provider, createStore } from 'jotai';
import { render, screen } from '../../../test/util/test-utils';
import EmptyFieldsCount from './EmptyFieldsCount';
import LayoutEmptyFieldReporter from './LayoutEmptyFieldReporter';
import { FormLayoutFormInfoProvider } from './LayoutFormInfoContext';
import { LayoutSlotStateContext } from './LayoutSlotState';

/**
 * @file Specs of the "+N empty" note: it counts the empty-field marks of its own container scope,
 * renders the translated text only while the layout hides empty fields and only when N > 0.
 */

// Translated as is (replacements applied): the real hook reports every unknown string to the backend.
vi.mock('../translation/Translation', () => {
    const translate = (input: string, replace?: Record<string, unknown>) =>
        Object.entries(replace ?? {}).reduce((text, [key, value]) => text.split(key).join(String(value)), input);
    return {
        default: ({ children }: { children: string }) => <>{children}</>,
        t: translate,
        useT: () => translate,
    };
});

function renderCount(hidingEmpty: boolean, reporters: ReactNode) {
    return render(
        <Provider store={createStore()}>
            <LayoutSlotStateContext.Provider value={{ emptiedSlots: new Set<string>(), hidingEmpty }}>
                <FormLayoutFormInfoProvider>
                    <EmptyFieldsCount />
                    {reporters}
                </FormLayoutFormInfoProvider>
            </LayoutSlotStateContext.Provider>
        </Provider>,
    );
}

const count = () => screen.queryByTestId('empty-fields-count');

describe('EmptyFieldsCount', () => {
    it('shows the number of hidden empty fields while hiding', () => {
        renderCount(true, <><LayoutEmptyFieldReporter pathId="price" /><LayoutEmptyFieldReporter pathId="notes" /></>);
        expect(count()?.textContent).toBe('+2 empty');
    });

    it('counts a path once', () => {
        renderCount(true, <><LayoutEmptyFieldReporter pathId="price" /><LayoutEmptyFieldReporter pathId="price" /></>);
        expect(count()?.textContent).toBe('+1 empty');
    });

    it('renders nothing without hidden fields', () => {
        renderCount(true, null);
        expect(count()).toBeNull();
    });

    it('renders nothing while the layout does not hide empty fields', () => {
        renderCount(false, <LayoutEmptyFieldReporter pathId="price" />);
        expect(count()).toBeNull();
    });
});
