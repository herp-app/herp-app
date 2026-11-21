import { useCallback, useEffect, useRef, useState } from 'react';
import _ from 'lodash';

/**
 * @file `useFormResync`: keeps a <Form> in step with a value that lives outside it (a designer
 * store). A Form takes its values on mount only; this hook gives it a `resetSignal` that goes up
 * whenever the outside value differs from what the form last sent, e.g. after an undo or when the
 * host completed what the form sent (a default it added, an id it gave). The form's own edits never
 * raise it, so typing in the form does not re-seed it.
 */

export interface IFormResync<T> {
    /** Pass to the Form's `resetSignal`. */
    resetSignal: number;
    /** Call with what the form sent (in the same shape as the outside value), before dispatching it. */
    formSent: (value: T) => void;
}

/** The reset signal for a Form that edits `outside`; compare in one shape (deep equality). */
export default function useFormResync<T>(outside: T): IFormResync<T> {
    // What the form shows as far as we know: the outside value it was seeded with, or what it sent.
    const shown = useRef<{ value: T }>({ value: outside });
    const [resetSignal, setResetSignal] = useState(0);

    useEffect(() => {
        if (_.isEqual(shown.current.value, outside)) return;
        shown.current = { value: outside };
        setResetSignal((signal) => signal + 1);
    }, [outside]);

    const formSent = useCallback((value: T) => {
        shown.current = { value };
    }, []);

    return { resetSignal, formSent };
}
