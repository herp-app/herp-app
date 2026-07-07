import type { ContextContract } from 'herp-context';
import { currentUser, defineContext } from 'herp-context';

/**
 * The context contracts a workflow node's inputs can draw from at runtime.
 * Declared here (schema-side) so the designer's pill picker offers exactly
 * the keys the engine's job context will fill: `trigger` (the trigger node's
 * outputs), `nodes.<id>` (outputs of already-executed upstream nodes),
 * `vars` (Variables-node assignments) and `workflow` (job metadata) —
 * plus the root `currentUser`.
 */

export const workflowTriggerContext = defineContext({
    key: 'trigger',
    availability: 'workflow-scope',
    schemaSource: 'from-node-output',
    valueSource: 'workflow',
    side: 'both',
    synced: false,
    description: "The trigger node's outputs that started the job.",
});

export const workflowNodesContext = defineContext({
    key: 'nodes',
    availability: 'workflow-scope',
    schemaSource: 'from-node-output',
    valueSource: 'workflow',
    side: 'both',
    synced: false,
    description: 'Outputs of already-executed nodes, keyed by node id.',
});

export const workflowVarsContext = defineContext({
    key: 'vars',
    availability: 'workflow-scope',
    schemaSource: 'from-node-output',
    valueSource: 'workflow',
    side: 'both',
    synced: false,
    description: 'Variables assigned by upstream Variables nodes.',
});

export const workflowInfoContext = defineContext({
    key: 'workflow',
    availability: 'workflow-scope',
    schemaSource: 'static',
    valueSource: 'workflow',
    side: 'both',
    synced: false,
    description: 'The running workflow (name, label, hid, startedAt).',
});

/** Everything the node-edit sidebar's pill picker may offer. */
export const workflowNodeEditContracts: ContextContract[] = [
    workflowTriggerContext,
    workflowNodesContext,
    workflowVarsContext,
    workflowInfoContext,
    currentUser,
];
