import NodeTypeMeta from '../NodeTypeMeta.js';
import NodeType from '../NodeType.js';
import NodeConfiguration from '../../nodeConfiguration/NodeConfiguration.js';
import ContentDidUpdateNode from './trigger/ContentDidUpdateNode.js';
import DebugNode from './output/DebugNode.js';
import DelayNode from './utility/DelayNode.js';
import Job from '../../../../workflowsExecution/job/Job.js';
import FormCollaborationEventNode from './trigger/FormCollaborationEventNode.js';
import FetchNode from './data/FetchNode.js';
import FormCollaborationChangeNode from './actions/FormCollaborationChangeNode.js';
import ValueNode from './data/ValueNode.js';
import ContentDidCreateNode from './trigger/ContentDidCreateNode.js';
import MicroserviceNode from './microservice/MicroserviceNode.js';
import ContentUpdateNode from './actions/ContentUpdateNode.js';
import NodeTypeMetaSchema from '../NodeTypeMetaSchema.js';

/**
 * List of all active NodeTypes for the system
 */
const nodeTypes = [
    // Triggers
    ContentDidUpdateNode,
    ContentDidCreateNode,
    FormCollaborationEventNode,

    // Outputs
    DebugNode,

    // Utilities
    DelayNode,

    // Data
    FetchNode,
    ValueNode,

    // Action
    FormCollaborationChangeNode,
    ContentUpdateNode,

    // Microservice
    MicroserviceNode,
];

/**
 * Returns all classes registered as nodeTypes
 * @returns 
 */
export function getNodeTypes() {
    return nodeTypes;
}

/**
 * Returns all meta's of every registered NodeType
 *
 * @export
 * @return {*}  {Array<NodeTypeMeta>}
 */
export function getAllNodeTypeMeta(): Array<NodeTypeMeta> {
    return nodeTypes.map((NodeTypeConstructor) => new NodeTypeMetaSchema().build(NodeTypeConstructor.meta));
}

/**
 * Creates a new NodeType with the specified NodeType.hid
 *
 * @export
 * @param {HerpId} id
 * @param {NodeConfiguration} nodeConfiguration
 * @param {Job} job
 * @return {*}  {NodeType}
 */
export async function createNodeType(nodeConfiguration: NodeConfiguration, job: Job): Promise<NodeType> {
    const WantedNodeTypeConstructor = nodeTypes.find(type => type.meta._hid.toString() === nodeConfiguration.nodeReference.toString());
    if (WantedNodeTypeConstructor === undefined) {
        return null;
    }
    const nodeType = new WantedNodeTypeConstructor(nodeConfiguration, job);
    
    return nodeType;
}


