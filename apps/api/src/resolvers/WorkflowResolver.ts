import FieldService from "../system/fields/FieldService";
import { ISchema } from "../system/schemas/ISchema";
import Schema from "../system/schemas/Schema";
import { populateByLevel } from "../system/schemas/SchemaUtils";
import FilterService from "../system/filters/FilterService";
import PermissionService from "../system/permissions/PermissionService";
import User from "../system/user/User";
import { IListFilter, IListResponse, IListSort } from "../system/utils/query/IQuery";
import { IWorkflow } from "../system/workflows/Workflow";
import WorkflowSchema from "../system/workflows/WorkflowSchemas";
import WorkflowService from "../system/workflows/WorkflowService";

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read Workflows",
    type: "allow",
    schema: `Workflow`,
    actions: ["read"]
});

/**
 * Resolver singleton to manage the permission for accessing workflows types
 *
 * @class WorkflowResolver
 */
class WorkflowResolver {
    private static instance: WorkflowResolver;

    /**
     * Creates an instance of WorkflowResolver.
     * @memberof WorkflowResolver
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionRead);
    }

    public static getInstance(): WorkflowResolver {
        if (!WorkflowResolver.instance) {
            WorkflowResolver.instance = new WorkflowResolver();
        }

        return WorkflowResolver.instance;
    }

    /**
     * Returns all Workflow types for api endpoints
     * This considers the Permission.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<IBaseWorkflow>>}
     * @memberof WorkflowResolver
     */
    public async getWorkflows(args: {
        user: User;
        filter?: IListFilter, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<IWorkflow>> {
        const { user, filter, limit, skip, sort } = args;
        const roles = await user.getRoles();

        PermissionService.getInstance().checkPermission(permissionRead, roles);

        const workflows = WorkflowService.getInstance().getWorkflows({filter, limit, skip, sort});
        const workflowsList = workflows.data.map(item => item.getValuesSave());
        return {
            data: workflowsList,
            length: workflows.length,
        };
    }

    /**
     * Returns a specific Workflow by id for api endpoints
     * This considers the Permission.
     *
     * @param {User} user
     * @param {string} id
     * @return {*}  {Promise<IBaseWorkflow>}
     * @memberof WorkflowResolver
     */
    public async getWorkflowById(id: string, user: User): Promise<IWorkflow> {
        const roles = await user.getRoles();

        PermissionService.getInstance().checkPermission(permissionRead, roles);
        
        return WorkflowService.getInstance().getWorkflow(id)?.getValuesSave() as IWorkflow;
    }



    public async getWorkflowSchema(user: User): Promise<{schema: ISchema, filterSchema: ISchema}> {
        const schema = new WorkflowSchema();

        // Populate form filter to fill with widget data
        const filterFormSchema = FilterService.getInstance().getFilterFormSchema(schema).getDefinition();
        const filterSchemaSchema = new Schema("FilterSchemaSchema").setField("structure", FieldService.getInstance().getFieldById("Field__keyValue.603fa96c6b1f762929c58e62"));
        const filterBC = filterSchemaSchema.build({structure: filterFormSchema});

        return {
            schema: schema.getDefinition(),
            filterSchema: (await populateByLevel({data: filterBC, exclude: [["bundle"]]})).structure as ISchema,
        };
    }
} 

export default WorkflowResolver;