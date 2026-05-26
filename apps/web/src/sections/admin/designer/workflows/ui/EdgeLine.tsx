import type { EdgeProps} from 'reactflow';
import type { INodeConfiguration } from '../workflowInterfaces';
import {  useTheme } from '@mui/material';
import { BaseEdge, getBezierPath, useNodes,} from 'reactflow';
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
  const nodes = useNodes() as INodeConfiguration[];

  const sourceNode = nodes.find(n => n.id === source);
  const targetNode = nodes.find(n => n.id === target);

  const startColor = colorMapping(sourceNode?.type, theme);
  const endColor = colorMapping(targetNode?.type, theme);

  const adjacent = targetX - sourceX;
  const opposite = targetY - sourceY;
//   const distance = Math.hypot(adjacent, opposite);
  const angleToAdd = adjacent < 0 && opposite < 0 ? 180
                                    : adjacent < 0 && opposite >= 0 ? -180
                                    : adjacent >= 0 && opposite < 0 ? -360
                                    : 0;
  const angle = Math.abs(((Math.atan(Math.abs(opposite) / Math.abs(adjacent)) * 180) / Math.PI ) + angleToAdd);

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
            
            <linearGradient id={`gradient-${id}`}x1="0%" y1="0%" x2="100%" y2="0%"  gradientTransform={`rotate(${angle}, 0.5, 0.5)`}>
                <stop offset="0%" stopColor={startColor} />
                <stop offset="100%" stopColor={endColor} />
            </linearGradient>
        </defs>

        <BaseEdge 
            path={edgePath} 
            markerEnd={`url(#head-${id})`}
            style={{
                stroke: `url(#gradient-${id})`,
                strokeWidth: "3px",
            }}
        />
    </>
  );
}
