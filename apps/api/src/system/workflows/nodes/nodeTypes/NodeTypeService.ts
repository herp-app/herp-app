import type { IListResponse, IListSort } from '../../../utils/query/IQuery.js';
import { getAllNodeTypeMeta, getNodeTypes, createNodeType  } from './types/index.js';
import NodeTypeMeta from './NodeTypeMeta.js';
import NodeType from './NodeType.js';
import NodeConfiguration from '../nodeConfiguration/NodeConfiguration.js';
import Job from '../../../workflowsExecution/job/Job.js';
import Filter from '../../../filters/Filter.js';
import { Query } from 'mingo';
import { buildQueryParameters } from '../../../utils/query/QueryUtils.js';
import HerpId from '../../../utils/idProvider/IdProvider.js';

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
    public getAllNodeTypesMeta(args?: { limit?: number; skip?: number; sort?: IListSort; filter?: Filter; }): IListResponse<NodeTypeMeta> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.getValuesSave() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            let cursor = query.find(this._nodeTypeMetaList);
            const count = query.find(this._nodeTypeMetaList).count();

            const list = cursor.all() as Array<NodeTypeMeta>;

            return {
                data: list,
                length: count,
            };
        }

        return {
            data: this._nodeTypeMetaList,
            length: this._nodeTypeMetaList.length,
        };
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
            throw new Error('There is no node type with this id. ' + id);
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


    public async getNodeTypeClassByHid(_hid: HerpId | string) {
        const nodeTypes = getNodeTypes();
        return nodeTypes.find(type => type.meta._hid.toString() === _hid.toString());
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
