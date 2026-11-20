import type { NodeProps } from 'reactflow';
import type { WorkflowNodeData } from '../workflowTypes';
import React, { useMemo } from 'react';
import { Box, Chip, Icon, Tooltip, Typography, alpha, useTheme } from '@mui/material';
import { grey } from '@mui/material/colors';
import ErrorIcon from '@mui/icons-material/Error';
import { NodeResizeControl, Position } from 'reactflow';
import { NodeDisplayHandle } from '../ui/NodeDisplay';
import { useWorkflowNodes } from '../WorkflowDesignerContext';
import { branchesOf, containerDimensions } from '../workflowMapping';
import colorMapping from '../utils/colorMapping';
import { useWorkflowTrace } from '../trace/WorkflowTraceContext';
import NodeTraceBadge from '../trace/NodeTraceBadge';
import { useWorkflowDropTarget } from '../WorkflowDropFeedbackContext';

/**
 * @file Canvas rendering of a loop container (forEach/while): a large dashed
 * group area with a label row — child nodes (`parentNode` = this id) lie
 * visually inside, nested loop containers included. Containers connect like
 * normal nodes on their own level (target handle left, one source handle
 * per branch right). While a node is dragged over it, the border marks it
 * as the drop target (solid) or as refusing the node (error color). In
 * trace mode the label row shows the aggregated iteration count of its
 * child runs.
 */
export default function WorkflowGroupNode({ id, data, selected }: NodeProps<WorkflowNodeData>) {
    const { descriptor } = data;
    const theme = useTheme();
    const branches = branchesOf({ data });
    const multiBranch = branches.length > 1;
    const groupColor = colorMapping(descriptor.group, theme);

    const trace = useWorkflowTrace();
    const traceInfo = trace?.nodeTraces.get(id);
    const dimmed = !!trace && !traceInfo;
    const errorText = data.errors?.join(' · ');
    const dropTarget = useWorkflowDropTarget(id);
    const borderColor = dropTarget === 'refuse'
        ? theme.palette.error.main
        : alpha(groupColor, dropTarget === 'accept' ? 1 : 0.9);

    // Manual resize (selected containers only). The children (nested
    // containers with their own size) fix the lower bound — shrinking below
    // their fit would push them out of the box.
    const nodes = useWorkflowNodes();
    const minSize = useMemo(
        () => containerDimensions(nodes.filter((node) => node.parentNode === id)),
        [nodes, id],
    );

    return (
        <>
            {/* Single bottom-right resize grip — a group-colored triangle
                with the resize cursor; no border/corner frame, the selection
                look stays the normal node shadow. */}
            {selected && (
                <NodeResizeControl
                    position="bottom-right"
                    minWidth={minSize.width}
                    minHeight={minSize.height}
                    style={{ background: 'transparent', border: 'none', width: 22, height: 22, cursor: 'nwse-resize' }}
                >
                    <Box
                        sx={{
                            position: 'absolute',
                            right: 3,
                            bottom: 3,
                            width: 0,
                            height: 0,
                            borderStyle: 'solid',
                            borderWidth: '0 0 14px 14px',
                            borderColor: `transparent transparent ${alpha(groupColor, 0.95)} transparent`,
                            pointerEvents: 'none',
                        }}
                    />
                </NodeResizeControl>
            )}
            <NodeDisplayHandle type="target" position={Position.Left} group={descriptor.group} />
            <Box
                sx={{
                    width: '100%',
                    height: '100%',
                    borderRadius: 2,
                    border: dropTarget ? '2px solid' : '2px dashed',
                    borderColor,
                    backgroundColor: alpha(groupColor, theme.palette.mode === 'dark' ? 0.12 : 0.08),
                    opacity: dimmed ? 0.35 : 1,
                    // Selection look mirrors the regular nodes (NodeDisplay).
                    ...(selected && {
                        boxShadow: `5px 5px 15px ${theme.palette.mode === 'dark' ? grey[600] : grey[400]}`,
                    }),
                }}
            >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 1 }}>
                    <Icon fontSize="small">{descriptor.icon ?? 'repeat'}</Icon>
                    <Typography variant="subtitle2">{data.label ?? descriptor.label}</Typography>
                    {data.comment && (
                        <Typography variant="caption" sx={{ fontStyle: 'italic', opacity: 0.85 }} noWrap>
                            {data.comment}
                        </Typography>
                    )}
                    {traceInfo?.iterations !== undefined && (
                        <Chip size="small" variant="outlined" label={`${traceInfo.iterations} iterations`} />
                    )}
                    {errorText && (
                        <Tooltip title={errorText}>
                            <ErrorIcon color="error" fontSize="small" />
                        </Tooltip>
                    )}
                </Box>
            </Box>
            <NodeTraceBadge nodeId={id} />
            {branches.map((branch, index) => {
                const top = `${((index + 1) / (branches.length + 1)) * 100}%`;
                return (
                    <React.Fragment key={branch}>
                        <NodeDisplayHandle
                            type="source"
                            position={Position.Right}
                            id={branch}
                            group={descriptor.group}
                            style={multiBranch ? { top } : undefined}
                        />
                        {multiBranch && (
                            <Typography
                                variant="caption"
                                sx={{
                                    position: 'absolute',
                                    left: '100%',
                                    top: `calc(${top} - 9px)`,
                                    marginLeft: 1,
                                    pointerEvents: 'none',
                                    whiteSpace: 'nowrap',
                                    color: 'text.secondary',
                                }}
                            >
                                {branch}
                            </Typography>
                        )}
                    </React.Fragment>
                );
            })}
        </>
    );
}
