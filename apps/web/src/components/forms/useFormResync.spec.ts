import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useFormResync from './useFormResync';

/**
 * @file Specs of `useFormResync`: the reset signal of a <Form> that edits a value kept outside it
 * goes up only when the outside value differs from what the form last sent (an undo, a value the
 * host completed), never for the form's own edits.
 */

describe('useFormResync', () => {
    it('keeps the signal for the first value and for the form\'s own edits', () => {
        const { result, rerender } = renderHook(({ outside }) => useFormResync(outside), { initialProps: { outside: { label: 'A' } } });
        expect(result.current.resetSignal).toBe(0);

        act(() => result.current.formSent({ label: 'B' }));
        rerender({ outside: { label: 'B' } });
        expect(result.current.resetSignal).toBe(0);
    });

    it('raises the signal when the outside value differs from what the form sent', () => {
        type Entry = { label: string; id?: string };
        const first: Entry = { label: 'A' };
        const { result, rerender } = renderHook(({ outside }) => useFormResync(outside), { initialProps: { outside: first } });
        act(() => result.current.formSent({ label: 'B' }));
        rerender({ outside: { label: 'B' } });

        // An undo: the outside value goes back.
        rerender({ outside: { label: 'A' } });
        expect(result.current.resetSignal).toBe(1);

        // The host completed what the form sent (e.g. gave a new entry its id).
        act(() => result.current.formSent({ label: 'C', id: '' }));
        rerender({ outside: { label: 'C', id: 'c-1' } });
        expect(result.current.resetSignal).toBe(2);
    });
});
