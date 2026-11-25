import type { ContextContract } from 'herp-context';
import { currentUser, defineContext } from 'herp-context';

/**
 * @file The context contracts a workflow node's inputs can draw from at runtime.
 * Declared here (schema-side) so the designer's pill picker offers exactly
 * the keys the engine's job context will fill: `trigger` (the trigger node's
 * outputs), `nodes.<id>` (outputs of already-executed upstream nodes),
 * `vars` (Variables-node assignments), `workflow` (job metadata), `loop`
 * (innermost loop) and `loops` (every enclosing loop of nested loops) —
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

export const workflowLoopContext = defineContext({
    key: 'loop',
    availability: 'workflow-scope',
    schemaSource: 'static',
    valueSource: 'workflow',
    side: 'both',
    synced: false,
    description: 'The loop scope inside a forEach/while container: item (forEach only) and index. '
        + 'Published by the designer only while a container child is selected.',
});

export const workflowLoopsContext = defineContext({
    key: 'loops',
    availability: 'workflow-scope',
    schemaSource: 'static',
    valueSource: 'workflow',
    side: 'both',
    synced: false,
    description: 'Every enclosing loop of nested forEach/while containers by container id '
        + '(`loops:<containerId>/item`, `loops:<containerId>/index`). '
        + 'Published by the designer only while a node inside nested loops is selected.',
});

/** Everything the node-edit sidebar's pill picker may offer. `loop` and
 *  `loops` are in the list, but their keys only become pickable while the
 *  publisher actually publishes them (selected node inside a container /
 *  inside nested containers). */
export const workflowNodeEditContracts: ContextContract[] = [
    workflowTriggerContext,
    workflowNodesContext,
    workflowVarsContext,
    workflowInfoContext,
    workflowLoopContext,
    workflowLoopsContext,
    currentUser,
];
