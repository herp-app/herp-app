import type { IFormState } from 'herp-types';
import { useEffect, useMemo, useRef } from 'react';
import { atom, useAtomValue } from 'jotai';
import { collaboratorsAtom, formMetaAtom, presenceAtom } from './atoms';
import { collectAllFields } from './internalHelpers';
import { useFormId } from './hooks';

type ListenerFunction = (state: IFormState) => void;

/** Fires the callback whenever any part of the form state changes (field value,
 *  meta, collaborators, presence). Uses an aggregated atom internally -- only
 *  use if you really need change notifications. The callback is kept in a ref
 *  so inline arrow functions from consumers don't cause spurious re-fires. */
export function useFormOnChange(callback: ListenerFunction): void {
    const formId = useFormId();

    const aggAtom = useMemo(() => atom((get) => {
        if (!formId) return undefined;
        const meta = get(formMetaAtom)[formId];
        if (!meta) return undefined;
        const renderedFields = collectAllFields(get, formId);
        const collaborators = get(collaboratorsAtom)[formId] ?? [];
        const presence = get(presenceAtom)[formId] ?? [];
        return {
            _hid: meta._hid,
            name: meta.name,
            layouts: meta.layouts,
            liveChanges: [] as IFormState["liveChanges"],
            presence,
            collaborators,
            schema: meta.schema,
            schemaComplete: meta.schemaComplete,
            user: meta.user,
            renderedFields,
            initialValues: meta.initialValues,
            debug: meta.debug,
            collaborationId: meta.collaborationId,
            formConfiguration: meta.formConfiguration,
        } as IFormState;
    }), [formId]);

    const state = useAtomValue(aggAtom);

    // Keep the callback in a ref so callers can pass inline arrow functions without
    // triggering spurious effect re-fires. The effect only runs when state changes.
    const callbackRef = useRef(callback);
    callbackRef.current = callback;

    useEffect(() => {
        if (state) callbackRef.current(state);
    }, [state]);
}
