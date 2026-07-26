import type { NodeTypes } from 'reactflow';
import WorkflowNode from './WorkflowNode';
import WorkflowGroupNode from './WorkflowGroupNode';
import WorkflowCommentNode from './WorkflowCommentNode';
import WorkflowPlaceholderNode from './WorkflowPlaceholderNode';
import WorkflowGhostNode from './WorkflowGhostNode';
import {
    WORKFLOW_COMMENT_NODE_TYPE,
    WORKFLOW_GHOST_NODE_TYPE,
    WORKFLOW_GROUP_NODE_TYPE,
    WORKFLOW_NODE_TYPE,
    WORKFLOW_PLACEHOLDER_NODE_TYPE,
} from '../workflowMapping';

/** Regular nodes render through the generic WorkflowNode; loop containers
 *  (forEach/while) through the group node children are placed into;
 *  empty-state hints and the edge-drop ghost are render-time overlays. */
export const nodeRegistry: NodeTypes = {
    [WORKFLOW_NODE_TYPE]: WorkflowNode,
    [WORKFLOW_GROUP_NODE_TYPE]: WorkflowGroupNode,
    [WORKFLOW_COMMENT_NODE_TYPE]: WorkflowCommentNode,
    [WORKFLOW_PLACEHOLDER_NODE_TYPE]: WorkflowPlaceholderNode,
    [WORKFLOW_GHOST_NODE_TYPE]: WorkflowGhostNode,
};
