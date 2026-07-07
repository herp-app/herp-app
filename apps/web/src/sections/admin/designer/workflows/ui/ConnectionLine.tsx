import type { ConnectionLineComponentProps } from 'reactflow';
import { getBezierPath } from 'reactflow';
import { useTheme } from '@mui/material';

/**
 * The in-flight connection preview. Plain bezier — dropping a connection
 * into empty space simply does nothing (nodes are added via the palette).
 */
export default function ConnectionLine({
    fromX,
    fromY,
    fromPosition,
    toX,
    toY,
    toPosition,
}: ConnectionLineComponentProps) {
    const theme = useTheme();
    const [edgePath] = getBezierPath({
        sourceX: fromX,
        sourceY: fromY,
        sourcePosition: fromPosition,
        targetX: toX,
        targetY: toY,
        targetPosition: toPosition,
    });

    return (
        <g>
            <path
                fill="none"
                stroke={theme.palette.text.primary}
                strokeWidth={1.5}
                className="animated"
                d={edgePath}
            />
        </g>
    );
}
