import type { ConnectionLineComponentProps } from 'reactflow';
import { Text } from "herp-ui";
import { useEffect, useRef, useState } from 'react';
import { getBezierPath } from 'reactflow';
import { Box, Icon, useTheme } from '@mui/material';
import T from '../../../../../components/translation/Translation';

/** What dropping the in-flight connection right now would do — reported to
 *  the designer on every render so onConnectEnd can spawn the ghost picker. */
export interface ConnectionDropState {
    /** True while the drag rests over empty canvas (not over a valid handle). */
    wouldSpawn: boolean;
    /** Flow coordinates for the spawned ghost node. */
    x: number;
    y: number;
    fromNodeId?: string;
    fromBranch?: string;
}

export const IDLE_DROP_STATE: ConnectionDropState = { wouldSpawn: false, x: 0, y: 0 };

/** Mouse must rest within this radius … */
const STILLNESS_RADIUS = 10;
/** … for this long before the ghost hint appears. */
const STILLNESS_MS = 200;

const GHOST_WIDTH = 200;
const GHOST_HEIGHT = 56;

/**
 * The in-flight connection preview. Resting the pointer over empty canvas
 * for a moment shows a dashed "Add node" hint — releasing then spawns the
 * ghost node with the node picker (see WorkflowGhostNode); the designer
 * learns about it through onDropStateChange.
 */
export default function ConnectionLine({
    fromX,
    fromY,
    fromPosition,
    toX,
    toY,
    toPosition,
    fromNode,
    fromHandle,
    connectionStatus,
    onDropStateChange,
}: ConnectionLineComponentProps & { onDropStateChange?: (state: ConnectionDropState) => void }) {
    const theme = useTheme();
    const [edgePath] = getBezierPath({
        sourceX: fromX,
        sourceY: fromY,
        sourcePosition: fromPosition,
        targetX: toX,
        targetY: toY,
        targetPosition: toPosition,
    });

    // Stillness detection: an interval samples the pointer position; once it
    // stays within the radius (and not over a valid target handle), the hint
    // shows. Any larger movement hides it again immediately.
    const pointer = useRef({ x: toX, y: toY });
    pointer.current = { x: toX, y: toY };
    const restingAt = useRef({ x: toX, y: toY });
    const [still, setStill] = useState(false);
    useEffect(() => {
        const timer = setInterval(() => {
            const distance = Math.hypot(
                pointer.current.x - restingAt.current.x,
                pointer.current.y - restingAt.current.y,
            );
            if (distance > STILLNESS_RADIUS) {
                restingAt.current = { ...pointer.current };
                setStill(false);
            } else {
                setStill(true);
            }
        }, STILLNESS_MS);
        return () => clearInterval(timer);
    }, []);

    const moved = Math.hypot(toX - restingAt.current.x, toY - restingAt.current.y) > STILLNESS_RADIUS;
    // Only source-handle drags can spawn (a new node never feeds an input
    // backwards), and never while hovering a valid target. Source handles
    // are the only ones carrying an id (their branch) in this designer.
    const wouldSpawn = still && !moved && connectionStatus !== 'valid'
        && fromHandle?.id !== null && fromHandle?.id !== undefined;

    onDropStateChange?.(wouldSpawn
        ? {
            wouldSpawn: true,
            x: toX,
            y: toY - GHOST_HEIGHT / 2,
            fromNodeId: fromNode?.id,
            fromBranch: fromHandle?.id ?? undefined,
        }
        : IDLE_DROP_STATE);

    return (
        <g>
            <path
                fill="none"
                stroke={theme.palette.text.primary}
                strokeWidth={1.5}
                className="animated"
                d={edgePath}
            />
            {wouldSpawn && (
                <foreignObject x={toX} y={toY - GHOST_HEIGHT / 2} width={GHOST_WIDTH} height={GHOST_HEIGHT}>
                    <Box
                        sx={{
                            borderRadius: 1,
                            border: `2px dashed ${theme.palette.divider}`,
                            color: theme.palette.text.secondary,
                            height: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1,
                            px: 2,
                            boxSizing: 'border-box',
                        }}
                    >
                        <Icon>add</Icon>
                        <Text><T>Add node</T></Text>
                    </Box>
                </foreignObject>
            )}
        </g>
    );
}
