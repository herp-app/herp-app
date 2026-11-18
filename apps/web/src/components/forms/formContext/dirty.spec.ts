import type { IFormFieldState } from 'herp-types';
import type { ReactNode } from 'react';
import { createElement } from 'react';
import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { Provider, createStore } from 'jotai';
import { isFieldDirty } from './internalHelpers';
import { useFormDirtyCount } from './hooks';
import { FormInstanceContext, fieldKey, fieldPathsAtom, fieldStateAtomFamily } from './atoms';

/**
 * @file Specs of the dirty rule of the form state: a field holds an unsaved change when it was
 * changed through the form, is not excluded and its value differs (deeply) from the initial one;
 * `useFormDirtyCount` counts those fields among all registered paths or the given ones, and
 * re-renders its consumer only when the count changes.
 */

const FORM_ID = 'dirty-form';

function fieldState(overrides: Partial<IFormFieldState>): IFormFieldState {
    return {
        _hid: 'Field__string.6a1f00000000000000000001',
        initialValue: 'a',
        value: 'a',
        touched: false,
        changed: false,
        error: null,
        errorShow: false,
        edits: [],
        focus: [],
        path: [],
        schemaPath: [],
        excluded: false,
        ...overrides,
    };
}

describe('isFieldDirty', () => {
    it('is false for an unchanged field', () => {
        expect(isFieldDirty(fieldState({}))).toBe(false);
    });

    it('is true for a changed field whose value differs', () => {
        expect(isFieldDirty(fieldState({ changed: true, value: 'b' }))).toBe(true);
    });

    it('is false for a changed field typed back to its initial value', () => {
        expect(isFieldDirty(fieldState({ changed: true, value: 'a' }))).toBe(false);
    });

    it('compares structured values deeply', () => {
        expect(isFieldDirty(fieldState({ changed: true, initialValue: { x: [1] }, value: { x: [1] } }))).toBe(false);
        expect(isFieldDirty(fieldState({ changed: true, initialValue: { x: [1] }, value: { x: [2] } }))).toBe(true);
    });

    it('is false for an excluded field', () => {
        expect(isFieldDirty(fieldState({ changed: true, value: 'b', excluded: true }))).toBe(false);
    });

    it('is false for a differing value never changed through the form', () => {
        expect(isFieldDirty(fieldState({ changed: false, value: 'b' }))).toBe(false);
    });
});

describe('useFormDirtyCount', () => {
    function setup() {
        const store = createStore();
        store.set(fieldPathsAtom, { [FORM_ID]: ['a', 'b', 'c'] });
        store.set(fieldStateAtomFamily(fieldKey(FORM_ID, 'a')), fieldState({ changed: true, value: 'x' }));
        store.set(fieldStateAtomFamily(fieldKey(FORM_ID, 'b')), fieldState({}));
        store.set(fieldStateAtomFamily(fieldKey(FORM_ID, 'c')), fieldState({ changed: true, value: 'y' }));
        const wrapper = ({ children }: { children: ReactNode }) => createElement(
            Provider,
            { store },
            createElement(FormInstanceContext.Provider, { value: FORM_ID }, children),
        );
        return { store, wrapper };
    }

    it('counts the dirty fields among all registered paths', () => {
        const { wrapper } = setup();
        const { result } = renderHook(() => useFormDirtyCount(), { wrapper });
        expect(result.current).toBe(2);
    });

    it('counts only among the given paths', () => {
        const { wrapper } = setup();
        const { result } = renderHook(() => useFormDirtyCount(['b', 'c']), { wrapper });
        expect(result.current).toBe(1);
    });

    it('is 0 outside a form', () => {
        const { result } = renderHook(() => useFormDirtyCount());
        expect(result.current).toBe(0);
    });

    it('follows edits, but re-renders only when the count changes', () => {
        const { store, wrapper } = setup();
        let renders = 0;
        const { result } = renderHook(() => {
            renders++;
            return useFormDirtyCount();
        }, { wrapper });
        const rendersBefore = renders;

        // Another keystroke in an already dirty field keeps the count.
        act(() => {
            store.set(fieldStateAtomFamily(fieldKey(FORM_ID, 'a')), fieldState({ changed: true, value: 'xy' }));
        });
        expect(result.current).toBe(2);
        expect(renders).toBe(rendersBefore);

        // Typing the value back to the initial one clears the change.
        act(() => {
            store.set(fieldStateAtomFamily(fieldKey(FORM_ID, 'a')), fieldState({ changed: true, value: 'a' }));
        });
        expect(result.current).toBe(1);

        // A newly registered dirty field is counted.
        act(() => {
            store.set(fieldStateAtomFamily(fieldKey(FORM_ID, 'd')), fieldState({ changed: true, value: 'z' }));
            store.set(fieldPathsAtom, { [FORM_ID]: ['a', 'b', 'c', 'd'] });
        });
        expect(result.current).toBe(2);
    });
});
