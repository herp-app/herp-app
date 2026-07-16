import type { NodeProps } from 'reactflow';
import type { INodeTypeDescriptor, WorkflowPlaceholderData } from '../workflowTypes';
import { useCallback, useMemo, useState } from 'react';
import { Box, Icon, Popover, Typography, styled } from '@mui/material';
import { Position } from 'reactflow';
import T from '../../../../../components/translation/Translation';
import { useWorkflowDesignerActions, useWorkflowNodes } from '../WorkflowDesignerContext';
import { NodeDisplayHandle } from '../ui/NodeDisplay';
import NodeSelector from '../ui/NodeSelector';
import { PLACEHOLDER_ACTION_ID, PLACEHOLDER_TRIGGER_ID, branchesOf, derivePlaceholders } from '../workflowMapping';

const DashedBox = styled(Box, {
    shouldForwardProp: (prop) => prop !== 'active',
})<{ active?: boolean }>(({ theme, active }) => ({
    borderRadius: theme.spacing(1),
    padding: theme.spacing(2),
    border: `2px dashed ${active ? theme.palette.text.secondary : theme.palette.divider}`,
    color: theme.palette.text.secondary,
    width: '100%',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    '&:hover': {
        borderColor: theme.palette.text.secondary,
    },
}));

/**
 * Empty-state hint node ("Add trigger" / "Add action"): dashed outline,
 * click opens ONLY the in-place picker popover — the sidebar stays out of
 * it. Picking materializes the real node at the hint's position (the
 * action hint wires it to the existing trigger) and the new node is
 * selected right away, so its settings open in the sidebar. Placeholders
 * are a render-time overlay (derivePlaceholders); they carry no designer
 * state and never cause store writes.
 */
export default function WorkflowPlaceholderNode({ data }: NodeProps<WorkflowPlaceholderData>) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const nodes = useWorkflowNodes();
    const { addNodePlaced } = useWorkflowDesignerActions();
    const isTrigger = data.kind === 'trigger';

    const filter = useCallback(
        (descriptor: INodeTypeDescriptor) => (isTrigger ? descriptor.trigger === true : descriptor.trigger !== true),
        [isTrigger],
    );

    // Same derivation the canvas overlay uses — the created node lands
    // exactly where the hint is shown.
    const placeholder = useMemo(() => {
        const id = isTrigger ? PLACEHOLDER_TRIGGER_ID : PLACEHOLDER_ACTION_ID;
        return derivePlaceholders(nodes).nodes.find((node) => node.id === id);
    }, [nodes, isTrigger]);

    const pick = useCallback((descriptor: INodeTypeDescriptor) => {
        setAnchor(null);
        if (!placeholder) return;
        const trigger = isTrigger ? undefined : nodes.find((node) => node.data.descriptor.trigger === true);
        addNodePlaced(descriptor, placeholder.position, trigger
            ? { nodeId: trigger.id, branch: branchesOf(trigger)[0] }
            : undefined);
    }, [addNodePlaced, isTrigger, nodes, placeholder]);

    return (
        <>
            {!isTrigger && <NodeDisplayHandle type="target" position={Position.Left} />}
            <DashedBox active={anchor !== null} onClick={(event) => setAnchor(event.currentTarget)}>
                <Icon>add</Icon>
                <Typography>
                    <T>{isTrigger ? 'Add trigger' : 'Add action'}</T>
                </Typography>
            </DashedBox>
            {isTrigger && <NodeDisplayHandle type="source" position={Position.Right} />}
            <Popover
                open={anchor !== null}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
                anchorOrigin={{ vertical: 'center', horizontal: 'right' }}
                transformOrigin={{ vertical: 'center', horizontal: 'left' }}
                className="nowheel nodrag"
            >
                <NodeSelector filter={filter} onSelect={pick} />
            </Popover>
        </>
    );
}
