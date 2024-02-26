import NodeTypeMeta from '../NodeTypeMeta';
import NodeType from '../NodeType';
import NodeConfiguration from '../../nodeConfiguration/NodeConfiguration';
import ContentDidUpdateNode from './trigger/ContentDidUpdateNode';
import DebugNode from './output/DebugNode';
import DelayNode from './utility/DelayNode';
import Job from '../../../../workflowsExecution/job/Job';
import FieldExtractorNode from './utility/FieldExtractorNode';
import FormCollaborationEventNode from './trigger/FormCollaborationEventNode';
import FetchNode from './data/FetchNode';
import FormCollaborationChangeNode from './actions/FormCollaborationChangeNode';
import ValueNode from './data/ValueNode';
import ContentDidCreateNode from './trigger/ContentDidCreateNode';
import MicroserviceNode from './microservice/MicroserviceNode';
import ContentUpdateNode from './actions/ContentUpdateNode';

/**
 * Returns all meta's of every registered NodeType
 *
 * @export
 * @return {*}  {Array<NodeTypeMeta>}
 */
export function getAllNodeTypeMeta(): Array<NodeTypeMeta> {
    return nodeTypes.map((NodeTypeConstructor) => new NodeTypeConstructor(undefined, undefined)?.metaData);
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
    const WantedNodeTypeConstructor = nodeTypes.find((NodeTypeConstructor) => {
        return new NodeTypeConstructor(undefined, undefined)?.metaData?._hid.toString() === nodeConfiguration.nodeReference.toString();
    });
    if (WantedNodeTypeConstructor === undefined) {
        return null;
    }
    const nodeType = new WantedNodeTypeConstructor(nodeConfiguration, job);
    
    return nodeType;
}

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
    FieldExtractorNode,

    // Data
    FetchNode,
    ValueNode,

    // Action
    FormCollaborationChangeNode,
    ContentUpdateNode,

    // Microservice
    MicroserviceNode,
];
