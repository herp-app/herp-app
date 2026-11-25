import type { CSSProperties } from 'react';
import type { HandleProps } from 'reactflow';
import type { NodeTypeGroup } from '../workflowTypes';
import { Handle } from 'reactflow';
import { groupAccent } from '../utils/colorMapping';

/**
 * @file The connection point of a workflow canvas node (ReactFlow Handle) in the node group's accent
 * colour (`--handle-color`; size and ring in reactflow.css, which loads after ReactFlow's own
 * styles). The node's face itself is herp-ui's FlowNode (nodes/WorkflowNode.tsx).
 */

type NodeDisplayHandleProps = HandleProps & {
    group?: NodeTypeGroup;
    className?: string;
    style?: CSSProperties;
};

export function NodeDisplayHandle({ group, className, style, ...handleProps }: NodeDisplayHandleProps) {
    const color = group ? `var(--herp-color-accent-${groupAccent(group)}-fill)` : 'var(--herp-color-border-control)';
    return <Handle {...handleProps} className={className} style={{ ...style, '--handle-color': color } as CSSProperties} />;
}
