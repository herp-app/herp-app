import NodeTypeMeta from '../NodeTypeMeta';
import NodeType from '../NodeType';
import NodeConfiguration from '../../nodeConfiguration/NodeConfiguration';
import ContentDidUpdateNode from './trigger/ContentDidUpdateNode';
import DebugNode from './output/DebugNode';
import DelayNode from './utility/DelayNode';
import Job from '../../../../workflowsExecution/job/Job';
import FormCollaborationEventNode from './trigger/FormCollaborationEventNode';
import FetchNode from './data/FetchNode';
import FormCollaborationChangeNode from './actions/FormCollaborationChangeNode';
import ValueNode from './data/ValueNode';
import ContentDidCreateNode from './trigger/ContentDidCreateNode';
import MicroserviceNode from './microservice/MicroserviceNode';
import ContentUpdateNode from './actions/ContentUpdateNode';
import NodeTypeMetaSchema from '../NodeTypeMetaSchema';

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


