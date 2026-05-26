import type { ISchema } from "../system/schemas/ISchema.js";
import type { IListFilter, IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { IWorkflow } from "../system/workflows/Workflow.js";
import FieldService from "../system/fields/FieldService.js";
import Schema from "../system/schemas/Schema.js";
import { populateByLevel, populateByPath, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import FilterService from "../system/filters/FilterService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import Workflow from "../system/workflows/Workflow.js";
import WorkflowSchema from "../system/workflows/WorkflowSchemas.js";
import WorkflowService from "../system/workflows/WorkflowService.js";
import SchemaService from "../system/schemas/SchemaService.js";

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read Workflows",
    type: "allow",
    schema: `Workflow`,
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a Workflow",
    type: "allow",
    schema: `Workflow`,
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a Workflow",
    type: "allow",
    schema: `Workflow`,
    actions: ["create"],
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
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
    }

    public static getInstance(): WorkflowResolver {
        if (!WorkflowResolver.instance) {
            WorkflowResolver.instance = new WorkflowResolver();
        }

        return WorkflowResolver.instance;
    }

    private async _populate (props: {data: Workflow}): Promise<IWorkflow> {
        const {data} = props;

        let output: IWorkflow = await populateByPath({data, populate: ["scope.data.nodeReference"]}) as IWorkflow;

        return output;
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
    public async getWorkflowById(id: string, user: User): Promise<Partial<IWorkflow>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        PermissionService.getInstance().checkPermission(permissionRead, roles);
        const workflow = WorkflowService.getInstance().getWorkflow(id);
        if (!workflow) {
            return undefined;
        }
        let output = await this._populate({data: workflow});

        return permissionReadChecker.applyPermissionOnContent(output);
    }



    public async getWorkflowSchema(user: User): Promise<{schema: ISchema, filterSchema: ISchema}> {
        const schema = new WorkflowSchema();

        // Populate form filter to fill with widget data
        const filterFormSchema = FilterService.getInstance().getFilterFormSchema(schema).getDefinition();
        const filterSchemaSchema = new Schema("FilterSchemaSchema").setField("structure", FieldService.getInstance().getFieldById("Field__keyValue.603fa96c6b1f762929c58e62"));
        const filterBC = filterSchemaSchema.build({structure: filterFormSchema});

        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
            filterSchema: (await populateByLevel({data: filterBC, exclude: [["bundle"]]})).structure as ISchema,
        };
    }


    /**
     * Creates a Workflow with user context
     *
     * @param {IWorkflow} workflow
     * @param {User} user
     * @return {*}  {Promise<Workflow>}
     * @memberof WorkflowResolver
     */
    public async createWorkflow(workflow: IWorkflow, user: User): Promise<Partial<IWorkflow>> {
        const roles = await user.getRoles();

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, workflow);

        const workflowContentWithPermission = permissionChecker.applyPermissionOnContent(workflow) as IWorkflow;
        // get schema with permissions
        const schema = SchemaService.getInstance().getSchema("workflow");
        const workflowToCreate = schema.build({
            ...workflowContentWithPermission,
            _hid: undefined,
            type: "workflow",
        });
        const workflowToReturn = await WorkflowService.getInstance().createWorkflow(workflowToCreate.values as IWorkflow);

        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(workflowToReturn);
    }

        /**
     * Update a Workflow with user context
     *
     * @param {IWorkflow} workflow
     * @param {User} user
     * @return {*}  {Promise<Workflow>}
     * @memberof WorkflowResolver
     */
        public async updateWorkflow(id: string, workflow: Partial<IWorkflow>, user: User): Promise<Partial<IWorkflow>> {
            const roles = await user.getRoles();
            const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, workflow);
            const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(workflow);
            
            const loadedWorkflow = await WorkflowService.getInstance().getWorkflow(id);
            const schemaUpdate = SchemaService.getInstance().getSchema("workflow");
            
            //  makes a complete dataset out of partial data considering the permissions (strips forbidden fields)
            const workflowUpdateData = schemaUpdate.build(toUpdateWithPermission as IWorkflow, loadedWorkflow.values);
    
            const workflowToReturn = await WorkflowService.getInstance().updateWorkflow(id, workflowUpdateData.values);
            
            return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(workflowToReturn);
        }
} 

export default WorkflowResolver;