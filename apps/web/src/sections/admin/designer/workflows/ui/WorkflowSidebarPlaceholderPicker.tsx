import type { Node } from 'reactflow';
import type { INodeTypeDescriptor, WorkflowPlaceholderData } from '../workflowTypes';
import { useCallback, useMemo } from 'react';
import { Box, Typography } from '@mui/material';
import T from '../../../../../components/translation/Translation';
import { useWorkflowDesignerActions, useWorkflowNodes } from '../WorkflowDesignerContext';
import { PLACEHOLDER_ACTION_ID, PLACEHOLDER_TRIGGER_ID, branchesOf, derivePlaceholders } from '../workflowMapping';
import NodeSelector from './NodeSelector';

/** Node types a placeholder may become: triggers for the trigger hint,
 *  everything else for the action hint. Memoize per kind when passing as a
 *  prop (referential stability). */
export function placeholderDescriptorFilter(kind: 'trigger' | 'action'): (descriptor: INodeTypeDescriptor) => boolean {
    return (descriptor) => (kind === 'trigger' ? descriptor.trigger === true : descriptor.trigger !== true);
}

/**
 * Shared pick flow for both placeholder pickers (sidebar panel and the
 * node's in-place popover): materialize the chosen type at the hint's
 * canvas position — the action hint additionally wires it to the existing
 * trigger — and clear the placeholder selection.
 */
export function usePlaceholderPick(kind: 'trigger' | 'action'): {
    placeholder: Node<WorkflowPlaceholderData> | undefined;
    pick: (descriptor: INodeTypeDescriptor) => void;
} {
    const nodes = useWorkflowNodes();
    const { addNodePlaced, selectPlaceholder } = useWorkflowDesignerActions();
    const isTrigger = kind === 'trigger';

    // Same derivation the canvas overlay uses — keeps the drop position in
    // sync with what the user sees.
    const placeholder = useMemo(() => {
        const id = isTrigger ? PLACEHOLDER_TRIGGER_ID : PLACEHOLDER_ACTION_ID;
        return derivePlaceholders(nodes).nodes.find((node) => node.id === id);
    }, [nodes, isTrigger]);

    const pick = useCallback((descriptor: INodeTypeDescriptor) => {
        if (!placeholder) return;
        const trigger = isTrigger ? undefined : nodes.find((node) => node.data.descriptor.trigger === true);
        addNodePlaced(descriptor, placeholder.position, trigger
            ? { nodeId: trigger.id, branch: branchesOf(trigger)[0] }
            : undefined);
        selectPlaceholder(undefined);
    }, [addNodePlaced, selectPlaceholder, isTrigger, nodes, placeholder]);

    return { placeholder, pick };
}

/**
 * Sidebar panel while an empty-state placeholder is selected: the node
 * picker restricted to the fitting types.
 */
export default function WorkflowSidebarPlaceholderPicker({ kind }: { kind: 'trigger' | 'action' }) {
    const { placeholder, pick } = usePlaceholderPick(kind);
    const filter = useMemo(() => placeholderDescriptorFilter(kind), [kind]);

    // The hint vanished (e.g. the part was just added) — nothing to pick for.
    if (!placeholder) return null;

    return <Box>
        <Typography variant="subtitle1" sx={{ p: 1 }}>
            <T>{kind === 'trigger' ? 'Choose a trigger' : 'Choose an action'}</T>
        </Typography>
        <NodeSelector filter={filter} onSelect={pick} />
    </Box>;
}
