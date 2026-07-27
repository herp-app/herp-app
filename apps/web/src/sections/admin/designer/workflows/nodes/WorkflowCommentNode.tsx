import type { NodeProps } from 'reactflow';
import type { WorkflowNodeData } from '../workflowTypes';
import React from 'react';
import { Box, Typography, alpha, useTheme } from '@mui/material';
import { grey } from '@mui/material/colors';
import { NodeResizeControl } from 'reactflow';
import OpenWithIcon from '@mui/icons-material/OpenWith';
import { COMMENT_DEFAULT_HEIGHT, COMMENT_DEFAULT_WIDTH } from '../workflowMapping';

/**
 * Canvas rendering of a decorative comment box: a large translucent area
 * BEHIND the regular nodes (zIndex -1) that visually groups whatever the
 * author places on top of it — no handles, no logic. Label and comment
 * render in the top-left corner; the box resizes like a loop container
 * (bottom-right grip). Dragging the box carries every intersecting
 * top-level node along (see the drag handlers in WorkflowDesigner).
 */
export default function WorkflowCommentNode({ data, selected }: NodeProps<WorkflowNodeData>) {
    const theme = useTheme();
    const dark = theme.palette.mode === 'dark';
    // Dark: white at 30%; light: translucent grey — the border repeats the
    // fill color fully opaque.
    const fill = dark ? alpha('#ffffff', 0.3) : alpha(grey[500], 0.3);
    const border = dark ? '#ffffff' : grey[500];

    return (
        <>
            {selected && (
                <NodeResizeControl
                    position="bottom-right"
                    minWidth={COMMENT_DEFAULT_WIDTH / 2}
                    minHeight={COMMENT_DEFAULT_HEIGHT / 2}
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
                            borderColor: `transparent transparent ${border} transparent`,
                            pointerEvents: 'none',
                        }}
                    />
                </NodeResizeControl>
            )}
            <Box
                sx={{
                    width: '100%',
                    height: '100%',
                    borderRadius: 2,
                    border: '1px solid',
                    borderColor: border,
                    backgroundColor: fill,
                    boxShadow: selected ? 4 : 0,
                    p: 1.25,
                }}
            >
                <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.75, maxWidth: '100%' }}>
                    {/* Solo-move grip: drags starting HERE move only the box
                        itself — the designer's drag handlers skip the
                        intersecting companions (className is the contract). */}
                    <Box
                        className="workflow-comment-solo"
                        title="Move comment only"
                        sx={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: 24,
                            height: 24,
                            flexShrink: 0,
                            borderRadius: 1,
                            cursor: 'move',
                            color: border,
                            '&:hover': { backgroundColor: fill },
                        }}
                    >
                        <OpenWithIcon fontSize="small" sx={{ pointerEvents: 'none' }} />
                    </Box>
                    {(data.label || data.comment) && (
                        <Box sx={{ minWidth: 0 }}>
                            {data.label && (
                                <Typography variant="subtitle2" sx={{ fontWeight: 600, lineHeight: 1.4 }}>
                                    {data.label}
                                </Typography>
                            )}
                            {data.comment && (
                                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', whiteSpace: 'pre-wrap' }}>
                                    {data.comment}
                                </Typography>
                            )}
                        </Box>
                    )}
                </Box>
            </Box>
        </>
    );
}
