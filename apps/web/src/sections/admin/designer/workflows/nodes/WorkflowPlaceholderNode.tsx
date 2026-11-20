import type { NodeProps } from 'reactflow';
import type { INodeTypeDescriptor, WorkflowPlaceholderData } from '../workflowTypes';
import { useCallback, useMemo, useState } from 'react';
import { Box, Icon, Popover, Typography, alpha, styled, useTheme } from '@mui/material';
import { Position } from 'reactflow';
import T from '../../../../../components/translation/Translation';
import { useWorkflowDesignerActions, useWorkflowEdges, useWorkflowNodes } from '../WorkflowDesignerContext';
import { NodeDisplayHandle } from '../ui/NodeDisplay';
import NodeSelector from '../ui/NodeSelector';
import colorMapping from '../utils/colorMapping';
import {
    DEFAULT_BRANCH,
    PLACEHOLDER_ACTION_ID,
    PLACEHOLDER_LOOP_ADD_PREFIX,
    PLACEHOLDER_TRIGGER_ID,
    branchesOf,
    canPlaceInContainer,
    derivePlaceholders,
} from '../workflowMapping';
import { nodeTypeBehavior } from '../nodeTypeBehaviors';

/**
 * @file The dashed empty-state hints ("Add trigger" / "Add action") and the loop overlays of a
 * container (fixed "Each item / iteration" start chip, "Add node" hint of an empty loop) with
 * their in-place node pickers — inside a loop the picker offers only what the container accepts
 * (loops up to the nesting limit, no pausing nodes).
 */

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

/** Fixed loop-start chip: the loop's "trigger" (the item). Solid, in the
 *  container's group color — connections can be dragged from its handle
 *  into the container to spawn the ghost picker. */
const StartChip = styled(Box, {
    shouldForwardProp: (prop) => prop !== 'chipColor',
})<{ chipColor: string }>(({ theme, chipColor }) => ({
    borderRadius: theme.spacing(3),
    padding: theme.spacing(0.75, 1.5),
    border: `2px solid ${chipColor}`,
    backgroundColor: alpha(chipColor, theme.palette.mode === 'dark' ? 0.25 : 0.15),
    color: theme.palette.text.primary,
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing(1),
}));

/**
 * Empty-state hint node ("Add trigger" / "Add action") and the loop
 * overlays: `loopStart` is the container's fixed item/iteration start (not
 * clickable — the "trigger" of a loop IS the item), `loopAdd` creates the
 * first child node of an empty container. Click opens ONLY the in-place
 * picker popover — the sidebar stays out of it. Picking materializes the
 * real node at the hint's position and selects it right away. Placeholders
 * are a render-time overlay (derivePlaceholders); they carry no designer
 * state and never cause store writes.
 */
export default function WorkflowPlaceholderNode({ data }: NodeProps<WorkflowPlaceholderData>) {
    const theme = useTheme();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const nodes = useWorkflowNodes();
    const edges = useWorkflowEdges();
    const { addNodePlaced } = useWorkflowDesignerActions();
    const isTrigger = data.kind === 'trigger';

    const container = useMemo(
        () => (data.containerId ? nodes.find((node) => node.id === data.containerId) : undefined),
        [nodes, data.containerId],
    );

    const filter = useCallback(
        (descriptor: INodeTypeDescriptor) => {
            // Loop children: what the container accepts — nested loops up to
            // the nesting limit, no triggers, comments or pausing nodes.
            if (data.kind === 'loopAdd') {
                return data.containerId !== undefined && canPlaceInContainer(descriptor, data.containerId, nodes);
            }
            return isTrigger ? descriptor.trigger === true : descriptor.trigger !== true;
        },
        [data.kind, data.containerId, isTrigger, nodes],
    );

    // Same derivation the canvas overlay uses — the created node lands
    // exactly where the hint is shown.
    const placeholder = useMemo(() => {
        const id = data.kind === 'loopAdd'
            ? `${PLACEHOLDER_LOOP_ADD_PREFIX}${data.containerId ?? ''}`
            : isTrigger ? PLACEHOLDER_TRIGGER_ID : PLACEHOLDER_ACTION_ID;
        return derivePlaceholders(nodes, edges).nodes.find((node) => node.id === id);
    }, [nodes, edges, data.kind, data.containerId, isTrigger]);

    const pick = useCallback((descriptor: INodeTypeDescriptor) => {
        setAnchor(null);
        if (!placeholder) return;
        if (data.kind === 'loopAdd') {
            // Child positions are container-relative; the engine's virtual
            // start wires roots automatically — no connectFrom needed.
            addNodePlaced(descriptor, placeholder.position, undefined, data.containerId);
            return;
        }
        const trigger = isTrigger ? undefined : nodes.find((node) => node.data.descriptor.trigger === true);
        addNodePlaced(descriptor, placeholder.position, trigger
            ? { nodeId: trigger.id, branch: branchesOf(trigger)[0] }
            : undefined);
    }, [addNodePlaced, data.kind, data.containerId, isTrigger, nodes, placeholder]);

    if (data.kind === 'loopStart') {
        const isForEach = nodeTypeBehavior(container?.data.descriptor.id).loopItemSource === true;
        const chipColor = colorMapping(container?.data.descriptor.group ?? 'logic', theme);
        return (
            <>
                <StartChip chipColor={chipColor}>
                    <Icon fontSize="small">{isForEach ? 'repeat' : 'loop'}</Icon>
                    <Typography variant="body2">
                        <T>{isForEach ? 'Each item' : 'Each iteration'}</T>
                    </Typography>
                </StartChip>
                {/* Id-carrying source handle: the ghost flow only arms for
                    handles with an id (the branch); loop roots need no edge,
                    the designer drops the branch for overlay sources. */}
                <NodeDisplayHandle type="source" position={Position.Right} id={DEFAULT_BRANCH} group={container?.data.descriptor.group} />
            </>
        );
    }

    if (data.kind === 'loopAdd') {
        return (
            <>
                <NodeDisplayHandle type="target" position={Position.Left} />
                <DashedBox active={anchor !== null} onClick={(event) => setAnchor(event.currentTarget)}>
                    <Icon>add</Icon>
                    <Typography>
                        <T>Add node</T>
                    </Typography>
                </DashedBox>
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
