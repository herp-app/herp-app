import type { NodeProps } from 'reactflow';
import type { INodeTypeDescriptor, WorkflowNodeData } from '../workflowTypes';
import React, { useEffect } from 'react';
import { Box, Chip, Typography, darken, lighten, useTheme } from '@mui/material';
import SettingsIcon from '@mui/icons-material/Settings';
import { Position, useUpdateNodeInternals } from 'reactflow';
import NodeDisplay, { NodeDisplayError, NodeDisplayHandle, NodeDisplayIcon, NodeDisplayText } from '../ui/NodeDisplay';
import { branchesOf, nodeSummaryLines } from '../workflowMapping';
import colorMapping from '../utils/colorMapping';
import { useWorkflowTrace } from '../trace/WorkflowTraceContext';
import NodeTraceBadge from '../trace/NodeTraceBadge';

/**
 * The single generic canvas node: NodeDisplay look, color by descriptor
 * group, icon/label from the descriptor (label overridable per instance).
 * Input handle left (except triggers), one output handle per branch right —
 * multiple branches are distributed vertically with a small label each.
 */
export default function WorkflowNode({ id, data, selected }: NodeProps<WorkflowNodeData>) {
    const { descriptor } = data;
    const branches = branchesOf({ data });
    const multiBranch = branches.length > 1;

    // Trace mode overlay: nodes that never ran are dimmed; ran nodes carry a
    // status badge (NodeTraceBadge). Null outside trace mode.
    const trace = useWorkflowTrace();
    const traceInfo = trace?.nodeTraces.get(id);
    const dimmed = !!trace && (!traceInfo || traceInfo.runs.length === 0);

    // ReactFlow only re-measures a node's handle bounds on mount, resize or
    // type/position-prop changes. Switch nodes derive their source handles
    // from `config.cases`, so a case add/remove/rename changes the handle
    // set without resizing the node — force a re-measure after the new
    // handle DOM is committed, or edges on new branches fail to render and
    // the stored positions of the remaining handles go stale.
    const updateNodeInternals = useUpdateNodeInternals();
    const branchesKey = branches.join(' ');
    useEffect(() => {
        updateNodeInternals(id);
    }, [id, branchesKey, updateNodeInternals]);

    return (
        <>
            {!descriptor.trigger && (
                <NodeDisplayHandle type="target" position={Position.Left} group={descriptor.group} />
            )}
            <Box sx={{ opacity: dimmed ? 0.35 : 1 }}>
                <WorkflowNodePreview
                    descriptor={descriptor}
                    label={data.label}
                    comment={data.comment}
                    summaryLines={nodeSummaryLines({ data })}
                    selected={selected}
                    errorText={data.errors?.join(' · ')}
                />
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

/** Handle-less display of a node type — canvas body + palette list item. */
export function WorkflowNodePreview(props: {
    descriptor: INodeTypeDescriptor;
    label?: string;
    /** Author note (the "why") — shown under the label. */
    comment?: string;
    /** Resolved config summary lines (see nodeSummaryLines). */
    summaryLines?: string[];
    small?: boolean;
    selected?: boolean;
    errorText?: string;
}) {
    const { descriptor, label, comment, summaryLines, small, selected, errorText } = props;
    const theme = useTheme();
    // Settings chips sit ON the group-colored node body — a lightened /
    // darkened variant of that color keeps them readable in both modes
    // (no generic grey outline).
    const groupColor = colorMapping(descriptor.group, theme);
    const chipBackground = theme.palette.mode === 'dark'
        ? darken(groupColor, 0.45)
        : lighten(groupColor, 0.6);

    return (
        <NodeDisplay group={descriptor.group} size={small ? 'small' : 'large'} selected={selected}>
            <NodeDisplayIcon icon={descriptor.icon} />
            <NodeDisplayText label={label ?? descriptor.label}>
                {comment && (
                    <Typography
                        variant="caption"
                        component="div"
                        sx={{ fontStyle: 'italic', opacity: 0.85, maxWidth: 220 }}
                    >
                        {comment}
                    </Typography>
                )}
                {(summaryLines ?? []).length > 0 && (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
                        {(summaryLines ?? []).map((line, index) => (
                            <Chip
                                key={index}
                                size="small"
                                icon={<SettingsIcon sx={{ fontSize: 12 }} />}
                                label={line}
                                sx={{
                                    height: 18,
                                    maxWidth: 220,
                                    backgroundColor: chipBackground,
                                    color: theme.palette.getContrastText(chipBackground),
                                    '& .MuiChip-icon': { color: 'inherit' },
                                    '& .MuiChip-label': { px: 0.75, fontSize: 11 },
                                }}
                            />
                        ))}
                    </Box>
                )}
            </NodeDisplayText>
            <NodeDisplayError errorText={errorText} />
        </NodeDisplay>
    );
}
