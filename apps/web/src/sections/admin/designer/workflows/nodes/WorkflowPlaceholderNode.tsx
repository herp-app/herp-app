import type { NodeProps } from 'reactflow';
import type { WorkflowPlaceholderData } from '../workflowTypes';
import { useMemo, useState } from 'react';
import { Box, Icon, Popover, Typography, styled } from '@mui/material';
import { Position } from 'reactflow';
import T from '../../../../../components/translation/Translation';
import { NodeDisplayHandle } from '../ui/NodeDisplay';
import NodeSelector from '../ui/NodeSelector';
import { placeholderDescriptorFilter, usePlaceholderPick } from '../ui/WorkflowSidebarPlaceholderPicker';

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
 * Empty-state hint node ("Add trigger" / "Add action"): dashed outline.
 * Clicking opens the in-place picker popover AND selects the placeholder
 * (via the regular ReactFlow selection path), so the sidebar shows the
 * fitting picker as well — both routes share usePlaceholderPick.
 * Placeholders are a render-time overlay (derivePlaceholders); they carry
 * no designer state and never cause store writes.
 */
export default function WorkflowPlaceholderNode({ data, selected }: NodeProps<WorkflowPlaceholderData>) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const { pick } = usePlaceholderPick(data.kind);
    const filter = useMemo(() => placeholderDescriptorFilter(data.kind), [data.kind]);
    const isTrigger = data.kind === 'trigger';

    return (
        <>
            {!isTrigger && <NodeDisplayHandle type="target" position={Position.Left} />}
            <DashedBox active={selected} onClick={(event) => setAnchor(event.currentTarget)}>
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
                <NodeSelector
                    filter={filter}
                    onSelect={(descriptor) => {
                        setAnchor(null);
                        pick(descriptor);
                    }}
                />
            </Popover>
        </>
    );
}
