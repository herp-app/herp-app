import { createNodeType, getAllNodeTypeMeta } from './types';
import NodeTypeMeta from './NodeTypeMeta';
import NodeType from './NodeType';
import NodeConfiguration from '../nodeConfiguration/NodeConfiguration';
import Job from '../../../workflowsExecution/job/Job';

/**
 * A service which is responsible for any operations with NodeType or NodeTypeMeta
 *
 * @class NodeTypeService
 */
class NodeTypeService {
    private static instance: NodeTypeService;

    private _nodeTypeMetaList: Array<NodeTypeMeta> = [];

    private constructor() {}

    public static getInstance(): NodeTypeService {
        if (!NodeTypeService.instance) {
            NodeTypeService.instance = new NodeTypeService();
            NodeTypeService.instance.init();
        }

        return NodeTypeService.instance;
    }

    public init() {
        this._nodeTypeMetaList = getAllNodeTypeMeta();
    }

    /**
     * Returns all available node types
     *
     * @return {*}  {Array<NodeTypeMeta>}
     * @memberof NodeTypeService
     */
    public getAllNodeTypes(): Array<NodeTypeMeta> {
        return this._nodeTypeMetaList;
    }

    /**
     * Returns a node type with the specific id
     *
     * @param {string} id
     * @return {*}  {NodeTypeMeta}
     * @memberof NodeTypeService
     */
    public getNodeTypeMetaById(id: string): NodeTypeMeta {
        const result = this._nodeTypeMetaList.find((node) => {
            const nodeId = node.id.toString();
            return nodeId === id;
        });
        if (result === undefined) {
            throw new Error('There is no node type with this id.');
        }
        return result;
    }

    /**
     * Creates a new NodeType with the specified NodeType.hid
     *
     * @param {HerpId} id
     * @param {NodeConfiguration} nodeConfiguration
     * @param {Job} job
     * @return {*}  {NodeType}
     * @memberof NodeTypeService
     */
    public async buildNodeTypeInstance(nodeConfiguration: NodeConfiguration, job: Job): Promise<NodeType> {
        return await createNodeType(nodeConfiguration, job);
    }

    /**
     * Returns all nodes type of a specific type e.g. trigger
     *
     * @param {string} type
     * @return {*}  {Array<NodeTypeMeta>}
     * @memberof NodeTypeService
     */
    public getNodeTypeByCategory(type: string): Array<NodeTypeMeta> {
        return this._nodeTypeMetaList.filter((node) => node.nodeType === type);
    }
}

export default NodeTypeService;
