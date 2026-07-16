import type { NodeTypes } from 'reactflow';
import WorkflowNode from './WorkflowNode';
import WorkflowGroupNode from './WorkflowGroupNode';
import WorkflowPlaceholderNode from './WorkflowPlaceholderNode';
import { WORKFLOW_GROUP_NODE_TYPE, WORKFLOW_NODE_TYPE, WORKFLOW_PLACEHOLDER_NODE_TYPE } from '../workflowMapping';

/** Regular nodes render through the generic WorkflowNode; loop containers
 *  (forEach/while) through the group node children are placed into;
 *  empty-state hints through the placeholder node (render-time overlay). */
export const nodeRegistry: NodeTypes = {
    [WORKFLOW_NODE_TYPE]: WorkflowNode,
    [WORKFLOW_GROUP_NODE_TYPE]: WorkflowGroupNode,
    [WORKFLOW_PLACEHOLDER_NODE_TYPE]: WorkflowPlaceholderNode,
};
