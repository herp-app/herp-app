import type { IFilter } from "../system/filters/Filter.js";
import type { INodeTypeMeta } from "../system/workflows/nodes/nodeTypes/NodeTypeMeta.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import FilterService from "../system/filters/FilterService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import SchemaService from "../system/schemas/SchemaService.js";
import User from "../system/user/User.js";
import NodeTypeMeta from "../system/workflows/nodes/nodeTypes/NodeTypeMeta.js";
import NodeTypeService from "../system/workflows/nodes/nodeTypes/NodeTypeService.js";

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read Nodes",
    type: "allow",
    schema: `Node`,
    actions: ["read"]
});

/**
 * Resolver singleton to manage the permission for accessing nodes types
 *
 * @class NodeResolver
 */
class NodeResolver {
    private static instance: NodeResolver;

    /**
     * Creates an instance of NodeResolver.
     * @memberof NodeResolver
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionRead);
    }

    public static getInstance(): NodeResolver {
        if (!NodeResolver.instance) {
            NodeResolver.instance = new NodeResolver();
        }

        return NodeResolver.instance;
    }

    /**
     * Returns all Node types for api endpoints
     * This considers the Permission.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<IBaseNode>>}
     * @memberof NodeResolver
     */
    public async getNodes(args: {
        user: User;
        filter?: IFilter<INodeTypeMeta>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<INodeTypeMeta>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("nodeTypeMeta");
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filterMask: IFilter = {
            ...args.filter ? args.filter : {},
            ...permissionFilterAddition,
        };
        const filter = FilterService.getInstance().getFilterSchema(schema).build(filterMask);


        const nodeTypes = NodeTypeService.getInstance().getAllNodeTypesMeta({skip, limit, sort, filter});

        return {
            data: permissionReadChecker.applyPermissionOnContents<INodeTypeMeta, NodeTypeMeta>(nodeTypes.data),
            length: nodeTypes.length,
        };
    }

    /**
     * Returns a specific Node by id for api endpoints
     * This considers the Permission.
     *
     * @param {User} user
     * @param {string} id
     * @return {*}  {Promise<IBaseNode>}
     * @memberof NodeResolver
     */
    public async getNodeById(user: User, id: string): Promise<INodeTypeMeta> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);
        
        return NodeTypeService.getInstance().getNodeTypeMetaById(id)?.getValuesSave() as INodeTypeMeta;
    }

    /**
     * Returns Nodes of a specific type for api endpoints e.g. trigger
     * This considers the Permission.
     *
     * @param {User} user
     * @param {string} type
     * @return {*}  {Promise<Array<IBaseNode>>}
     * @memberof NodeResolver
     */
    public async getNodesByType(user: User, type: string): Promise<Array<INodeTypeMeta>> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        return NodeTypeService.getInstance().getNodeTypeByCategory(type)?.map((node) => node.getValuesSave() as INodeTypeMeta);
    }
} 

export default NodeResolver;