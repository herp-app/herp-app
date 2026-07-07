import type { NodeTypes } from 'reactflow';
import WorkflowNode from './WorkflowNode';
import { WORKFLOW_NODE_TYPE } from '../workflowMapping';

/** All canvas nodes render through the single generic WorkflowNode. */
export const nodeRegistry: NodeTypes = {
    [WORKFLOW_NODE_TYPE]: WorkflowNode,
};
