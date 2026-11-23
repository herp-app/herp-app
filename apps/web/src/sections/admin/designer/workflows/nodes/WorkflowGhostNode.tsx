import type { NodeProps } from 'reactflow';
import { Text } from "herp-ui";
import type { WorkflowGhostData } from '../workflowTypes';
import { useEffect, useRef, useState } from 'react';
import { Box, Icon, Popover, styled } from '@mui/material';
import { Position } from 'reactflow';
import T from '../../../../../components/translation/Translation';
import { NodeDisplayHandle } from '../ui/NodeDisplay';
import NodeSelector from '../ui/NodeSelector';

const DashedBox = styled(Box)(({ theme }) => ({
    borderRadius: theme.spacing(1),
    padding: theme.spacing(2),
    border: `2px dashed ${theme.palette.text.secondary}`,
    color: theme.palette.text.secondary,
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
}));

/**
 * Pending node spawned by dropping a connection onto empty canvas: dashed
 * "Add node" box already wired (dashed) to the dragged branch, with the
 * node picker popover opening immediately. Picking materializes the real
 * node + edge in one history entry; closing the popover discards the ghost.
 * Render-time overlay like the placeholders — never in the designer store.
 */
export default function WorkflowGhostNode({ data }: NodeProps<WorkflowGhostData>) {
    const boxRef = useRef<HTMLDivElement | null>(null);
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);

    // The picker opens right away — the ghost exists to be decided on.
    useEffect(() => {
        setAnchor(boxRef.current);
    }, []);

    return (
        <>
            <NodeDisplayHandle type="target" position={Position.Left} />
            <DashedBox ref={boxRef} onClick={() => setAnchor(boxRef.current)}>
                <Icon>add</Icon>
                <Text><T>Add node</T></Text>
            </DashedBox>
            <Popover
                open={anchor !== null}
                anchorEl={anchor}
                onClose={() => {
                    setAnchor(null);
                    data.onCancel();
                }}
                anchorOrigin={{ vertical: 'center', horizontal: 'right' }}
                transformOrigin={{ vertical: 'center', horizontal: 'left' }}
                className="nowheel nodrag"
            >
                <NodeSelector
                    filter={data.filter}
                    onSelect={(descriptor) => {
                        setAnchor(null);
                        data.onPick(descriptor);
                    }}
                />
            </Popover>
        </>
    );
}
