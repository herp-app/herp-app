import type { IListFilter, IListResponse, IListSort } from '../utils/query/IQuery.js';
import type { IWorkflow } from './Workflow.js';
import { Query } from 'mingo';
import ConfigurationDAO from '../configurations/ConfigurationDAO.js';
import ConfigurationService from '../configurations/ConfigurationService.js';
import { setConfiguration } from '../configurations/ConfigurationUtils.js';
import { buildQueryParameters } from '../utils/query/QueryUtils.js';
import Workflow from './Workflow.js';
import WorkflowSchema from './WorkflowSchemas.js';

/**
 * Service singleton to work with workflows
 *
 * @class WorkflowService
 */
class WorkflowService {
    private static instance: WorkflowService;
    private _workflows: Array<Workflow> = [];

    private constructor() {}

    public static getInstance(): WorkflowService {
        if (!WorkflowService.instance) {
            WorkflowService.instance = new WorkflowService();
        }

        return WorkflowService.instance;
    }

    public async init() {
        const workflowConfigs = await ConfigurationService.getInstance().getConfigurationsByType('workflow');

        for (const workflowConfig of workflowConfigs) {
            await setConfiguration<IWorkflow, WorkflowSchema, Workflow>(
                workflowConfig as IWorkflow,
                new WorkflowSchema(),
                this._workflows,
                workflow => workflow.name === (workflowConfig as IWorkflow).name && workflow.bundle.toString() === (workflowConfig as IWorkflow).bundle.toString(),
            );
        }
    }

    /**
     * Creates a new workflow
     *
     * @param {IWorkflow} workflowConfiguration
     * @return {*}  {Promise<Workflow>}
     * @memberof WorkflowService
     */
    public async createWorkflow(workflowConfiguration: IWorkflow): Promise<Workflow> {
        const schema = new WorkflowSchema();
        const newWorkflows = schema.build(workflowConfiguration);

        const existingWorkflowArrayIndex = this._workflows.findIndex(workflow => workflow.name === workflowConfiguration.name && workflow.bundle.toString() === workflowConfiguration.bundle.toString()); // name property has to be unique

        if (existingWorkflowArrayIndex < 0) {
            this._workflows.push(newWorkflows);
            await ConfigurationDAO.getInstance().set(newWorkflows.values);
            return newWorkflows;
        } else {
            throw new Error(`The Workflow ${newWorkflows.name} can not be created. The workflow already exists.`);
        }
    }



    /**
     * Updates an existing Workflow
     *
     * @param {string} id
     * @param {IWorkflow} workflowConfiguration
     * @return {*}  {Promise<Workflow>}
     * @memberof WorkflowService
     */
    public async updateWorkflow(id: string, workflowConfiguration: IWorkflow): Promise<Workflow> {

        const existingWorkflowArrayIndex = this._workflows.findIndex(workflow => workflow._hid.toString() === id); // name property has to be unique

        if (existingWorkflowArrayIndex >= 0) {
            this._workflows[existingWorkflowArrayIndex] = this._workflows[existingWorkflowArrayIndex].schema.build(workflowConfiguration, this._workflows[existingWorkflowArrayIndex].values);
            await ConfigurationDAO.getInstance().set(this._workflows[existingWorkflowArrayIndex].values);
            return this._workflows[existingWorkflowArrayIndex];
        } else {
            throw new Error(`The Workflow ${workflowConfiguration.name} with the id ${id} does not exist.`);
        }
    }


    /**
     * Returns all Workflows
     *
     * @return {*}  {Array<Workflow>}
     * @memberof WorkflowService
     */
    public getWorkflows(args?: { 
        limit?: number; 
        skip?: number; 
        sort?: IListSort; 
        filter?: IListFilter; 
     }): IListResponse<Workflow> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });

            let query = new Query(queryParams.filter);
            let cursor = query.find(this._workflows);

            const count = query.find(this._workflows).count();
            
            cursor.sort(queryParams.sort)
            .skip(queryParams.skip)
            .limit(queryParams.limit);
            
            const list = cursor.all() as Array<Workflow>;

            return {
                data: list,
                length: count,
            };
        }

        return {
            data: this._workflows,
            length: this._workflows.length,
        };
    }

    /**
     * Returns the Workflow with the provided HerpId
     *
     * @param {HerpId} id
     * @return {*}  {Workflow}
     * @memberof WorkflowService
     */
    public getWorkflow(id: string): Workflow {
        return this._workflows.find((workflow) => workflow._hid.toString() === id);
    }
}

export default WorkflowService;
