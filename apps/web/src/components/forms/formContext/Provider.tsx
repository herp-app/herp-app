import type { ISchema, IUser, IValues, IFormState } from 'herp-types';
import React, { useEffect, useMemo, useRef } from 'react';
import { useSetAtom } from 'jotai';
import { FormValidationModes } from 'herp-types';
import { type IFormMeta, FormInstanceContext } from './atoms';
import { stateValueBuilder } from './validation';
import { seedFormActionAtom, cleanupFormActionAtom } from './actions';
import FormLayoutMetaBridge from '../FormLayoutMetaBridge';

let instanceCounter = 0;

interface FormProviderProps {
    name: IFormState["name"];
    _hid: IFormState["_hid"];
    layouts?: IFormState["layouts"];
    values: IValues;
    schema: ISchema;
    user: IUser;
    collaborationId?: string;
    formConfiguration?: Partial<IFormState["formConfiguration"]>;
    /** Increment to re-seed all field atoms with current `values` — discards local edits. */
    resetSignal?: number;
    children: React.ReactNode;
}

/** Build the meta + initial field state from the current props. Used by both
 *  the synchronous initial seed and the resetSignal-driven re-seed. */
function buildFormState(props: FormProviderProps) {
    let formSchema: ISchema = {};
    const mainLayout = props.layouts?.find((layout) => layout.for === undefined);
    if (mainLayout) {
        for (const slot of mainLayout.slots) {
            if (!slot.element) continue;
            for (const [fieldName, field] of Object.entries(props.schema)) {
                const elementHid = typeof slot.element === "object" ? slot.element._hid.toString() : slot.element.toString();
                if (field._hid === elementHid) {
                    formSchema[fieldName] = field;
                }
            }
        }
    }
    if (!mainLayout) {
        formSchema = props.schema;
    }

    const formConfiguration: IFormState["formConfiguration"] = {
        mode: FormValidationModes.create,
        ...(props.formConfiguration ?? {}),
    };

    const meta: IFormMeta = {
        _hid: props._hid,
        name: props.name,
        layouts: props.layouts,
        schema: formSchema,
        schemaComplete: props.schema,
        user: props.user,
        initialValues: props.values,
        collaborationId: props.collaborationId,
        formConfiguration,
        debug: false,
    };

    const initialFields = stateValueBuilder(formSchema, props.values, formConfiguration);
    return { meta, initialFields };
}

/** Wraps the form's subtree, generates an instance ID, seeds all per-form atoms
 *  synchronously on first render (so children see populated state), and cleans
 *  up on unmount to avoid leaking atomFamily entries. */
export function FormProvider(props: FormProviderProps) {
    const instanceId = useMemo(() => `form-${instanceCounter++}`, []); // eslint-disable-line react-hooks/exhaustive-deps

    const seed = useSetAtom(seedFormActionAtom);
    const cleanup = useSetAtom(cleanupFormActionAtom);

    // Synchronous initialization on first render so children see populated state on their first render.
    const initRef = useRef(false);
    if (!initRef.current) {
        initRef.current = true;
        const { meta, initialFields } = buildFormState(props);
        seed({ formId: instanceId, meta, fields: initialFields });
    }

    // Re-seed atoms when resetSignal changes (skip first effect run — initial seed already happened above).
    const skipFirstResetRef = useRef(true);
    useEffect(() => {
        if (skipFirstResetRef.current) {
            skipFirstResetRef.current = false;
            return;
        }
        const { meta, initialFields } = buildFormState(props);
        seed({ formId: instanceId, meta, fields: initialFields });
    }, [props.resetSignal]); // eslint-disable-line react-hooks/exhaustive-deps

    // Cleanup on unmount -- drop this instance's slices and atomFamily entries.
    useEffect(() => {
        return () => cleanup({ formId: instanceId });
    }, [instanceId, cleanup]);

    return (
        <FormInstanceContext.Provider value={instanceId}>
            <FormLayoutMetaBridge />
            {props.children}
        </FormInstanceContext.Provider>
    );
}
