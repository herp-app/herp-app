import type { ISchema, IValues, IWorkflow } from 'herp-types';
import { useCallback, useMemo } from 'react';
import { useHydrateAtoms } from 'jotai/utils';
import { ScopeProvider } from 'jotai-scope';
import Form from '../../../../../components/forms/Form';
import LoadingConfiguration from '../../../../../ui/loadingIndicators/LoadingConfiguration';
import useConfiguration from '../../../../../utils/useConfiguration';
import { showOnlyHumanUsersAtom } from '../../../../../app/AppContext';
import { useWorkflowDesignerActions, useWorkflowMeta, useWorkflowRestoreVersion } from '../WorkflowDesignerContext';

/**
 * @file Workflow-level settings form (label, name, debug, disabled, cancellable, concurrency, priority, …).
 */

/**
 * Workflow-level settings form. Uses the backend's own config schema
 * (`GET /workflows/schema`) filtered down to the meta fields — nodes/edges
 * are edited on the canvas, `type`/`_hid` are system-managed. `name` and
 * `bundle` stay in the form: both are required to create a workflow.
 */
const META_FIELDS: ReadonlyArray<keyof IWorkflow & string> = [
    'label',
    'name',
    'bundle',
    'description',
    'icon',
    'debug',
    'disabled',
    'cancellable',
    'concurrency',
    'priority',
    'timeout',
    'runAs',
];

/** Atoms scoped for the meta form subtree (stable module-level reference). */
const SCOPED_ATOMS = [showOnlyHumanUsersAtom];

/** Flips the EXISTING global human-users-only lever inside this scope only:
 *  a workflow's runAs identity is typically an app account, so its user
 *  picker must offer non-human users too. No parallel mechanism — the same
 *  atom that will later back the app-wide setting. */
function ShowAllUsersScope({ children }: { children: React.ReactNode }) {
    useHydrateAtoms([[showOnlyHumanUsersAtom, false]]);
    return <>{children}</>;
}

export default function WorkflowSidebarMetaForm() {
    const meta = useWorkflowMeta();
    const { setMeta } = useWorkflowDesignerActions();
    // Re-seed the mounted form after undo/redo so it shows (and re-applies)
    // the restored meta instead of the stale pre-undo values.
    const restoreVersion = useWorkflowRestoreVersion();
    const { data: schemaLoaded } = useConfiguration<{ schema: ISchema }>('/workflows/schema');

    const filteredSchema = useMemo<ISchema | undefined>(() => {
        if (!schemaLoaded) return undefined;
        const out: ISchema = {};
        for (const key of META_FIELDS) {
            if (schemaLoaded.schema[key]) out[key] = schemaLoaded.schema[key];
        }
        return out;
    }, [schemaLoaded]);

    const values = useMemo<IValues>(() => {
        const out: IValues = { _hid: '' };
        for (const key of META_FIELDS) {
            const value = meta[key];
            if (value !== undefined) (out as Record<string, unknown>)[key] = value;
        }
        return out;
    }, [meta]);

    const handleChange = useCallback((formValues: IValues) => {
        // META_FIELDS keys missing from the payload are deletions: FormAction
        // omits cleared (null/undefined) fields, so merging a patch over the
        // previous meta would resurrect every cleared optional value.
        const next: Partial<IWorkflow> = { ...meta };
        for (const key of META_FIELDS) {
            if (formValues[key] !== undefined) (next as Record<string, unknown>)[key] = formValues[key];
            else delete (next as Record<string, unknown>)[key];
        }
        setMeta(next);
    }, [meta, setMeta]);

    if (!filteredSchema) {
        return <LoadingConfiguration />;
    }

    return <ScopeProvider atoms={SCOPED_ATOMS}>
        <ShowAllUsersScope>
            <Form
                showSaveButton={false}
                hid={'workflowConfigurationEdit'}
                name="workflowConfigurationEdit"
                schema={filteredSchema}
                values={values}
                onChange={handleChange}
                publishContext={false}
                resetSignal={restoreVersion}
            />
        </ShowAllUsersScope>
    </ScopeProvider>;
}
