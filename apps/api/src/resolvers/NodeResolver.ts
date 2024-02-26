import PermissionService from "../system/permissions/PermissionService";
import User from "../system/user/User";
import { INodeTypeMeta } from "../system/workflows/nodes/nodeTypes/NodeTypeMeta";
import NodeTypeService from "../system/workflows/nodes/nodeTypes/NodeTypeService";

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
    public async getNodes(user: User): Promise<Array<INodeTypeMeta>> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        return NodeTypeService.getInstance().getAllNodeTypes()?.map((node) => node.getValuesSave() as INodeTypeMeta);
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