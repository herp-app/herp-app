import type { EdgeProps } from 'reactflow';
import type { WorkflowNodeData } from '../workflowTypes';
import { useTheme } from '@mui/material';
import { BaseEdge, getBezierPath, useNodes } from 'reactflow';
import colorMapping from '../utils/colorMapping';

export default function EdgeLine({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
}: EdgeProps) {
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const theme = useTheme();
  const nodes = useNodes<WorkflowNodeData>();

  const sourceNode = nodes.find(n => n.id === source);
  const targetNode = nodes.find(n => n.id === target);

  // Overlay nodes (loop-start chip) carry no descriptor — inherit the
  // enclosing container's group so the gradient starts in its color.
  type GroupName = Parameters<typeof colorMapping>[0];
  const groupOf = (node?: typeof sourceNode): GroupName => {
    const data = node?.data as { descriptor?: { group?: GroupName } } | undefined;
    if (data?.descriptor?.group) return data.descriptor.group;
    if (node?.parentNode) {
      const parent = nodes.find(n => n.id === node.parentNode);
      return (parent?.data as { descriptor?: { group?: GroupName } } | undefined)?.descriptor?.group;
    }
    return undefined;
  };
  const startColor = colorMapping(groupOf(sourceNode), theme);
  const endColor = colorMapping(groupOf(targetNode), theme);

  const adjacent = targetX - sourceX;
  const opposite = targetY - sourceY;
  const angleToAdd = adjacent < 0 && opposite < 0 ? 180
                                    : adjacent < 0 && opposite >= 0 ? -180
                                    : adjacent >= 0 && opposite < 0 ? -360
                                    : 0;
  const angle = Math.abs(((Math.atan(Math.abs(opposite) / Math.abs(adjacent)) * 180) / Math.PI) + angleToAdd);

  return (
    <>
        <defs>
            <marker
                id={`head-${id}`}
                markerHeight={7}
                markerWidth={5}
                refX={4}
                refY={3.5}
                orient={0}
            >
                <polygon points="0 0, 5 3.5, 0 7" fill={endColor} />
            </marker>

            <linearGradient id={`gradient-${id}`} x1="0%" y1="0%" x2="100%" y2="0%" gradientTransform={`rotate(${angle}, 0.5, 0.5)`}>
                <stop offset="0%" stopColor={startColor} />
                <stop offset="100%" stopColor={endColor} />
            </linearGradient>
        </defs>

        <BaseEdge
            path={edgePath}
            markerEnd={`url(#head-${id})`}
            style={{
                stroke: `url(#gradient-${id})`,
                // Selected feedback: slightly thicker line (the arrow head
                // scales along — marker units default to strokeWidth). 2px
                // beside the calmer card nodes (designer, 2026-11-20).
                strokeWidth: selected ? "3px" : "2px",
            }}
        />
    </>
  );
}
