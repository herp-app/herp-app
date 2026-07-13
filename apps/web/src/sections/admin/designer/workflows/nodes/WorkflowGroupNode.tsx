import type { NodeProps } from 'reactflow';
import type { WorkflowNodeData } from '../workflowTypes';
import React from 'react';
import { Box, Chip, Icon, Tooltip, Typography, alpha, useTheme } from '@mui/material';
import ErrorIcon from '@mui/icons-material/Error';
import { Position } from 'reactflow';
import { NodeDisplayHandle } from '../ui/NodeDisplay';
import { branchesOf } from '../workflowMapping';
import colorMapping from '../utils/colorMapping';
import { useWorkflowTrace } from '../trace/WorkflowTraceContext';
import NodeTraceBadge from '../trace/NodeTraceBadge';

/**
 * Canvas rendering of a loop container (forEach/while): a large dashed
 * group area with a label row — child nodes (`parentNode` = this id) lie
 * visually inside and are clamped by extent:'parent'. Containers connect
 * like normal nodes on the top level (target handle left, one source
 * handle per branch right). In trace mode the label row shows the
 * aggregated iteration count of its child runs.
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

    return (
        <>
            <NodeDisplayHandle type="target" position={Position.Left} group={descriptor.group} />
            <Box
                sx={{
                    width: '100%',
                    height: '100%',
                    borderRadius: 2,
                    border: '2px dashed',
                    borderColor: selected ? 'primary.main' : alpha(groupColor, 0.9),
                    backgroundColor: alpha(groupColor, theme.palette.mode === 'dark' ? 0.12 : 0.08),
                    opacity: dimmed ? 0.35 : 1,
                }}
            >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 1 }}>
                    <Icon fontSize="small">{descriptor.icon ?? 'repeat'}</Icon>
                    <Typography variant="subtitle2">{data.label ?? descriptor.label}</Typography>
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
