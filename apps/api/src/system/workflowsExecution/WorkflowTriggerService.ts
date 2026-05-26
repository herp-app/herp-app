import type { IPortsData } from '../workflows/IWorkflow.js';
import User from '../user/User.js';
import HerpId from '../utils/idProvider/IdProvider.js';
import TriggerNodeType from '../workflows/nodes/nodeTypes/TriggerNodeType.js';
import Workflow from '../workflows/Workflow.js';
import WorkflowService from '../workflows/WorkflowService.js';
import JobService from './job/JobService.js';
import RunnerService from './runner/RunnerService.js';

type C<U> = { new (...args: any[]): U };

/**
 * Service which handles the triggering of workflows
 *
 * @class WorkflowTriggerService
 */
class WorkflowTriggerService {
    private static instance: WorkflowTriggerService;

    private constructor() {}
    public static getInstance(): WorkflowTriggerService {
        if (!WorkflowTriggerService.instance) {
            WorkflowTriggerService.instance = new WorkflowTriggerService();
        }

        return WorkflowTriggerService.instance;
    }

    /**
     * Resolve all Workflows that have trigger nodes set to be active on this trigger
     * @param nodeType 
     * @param payload 
     * @returns 
     */
    private async _findTriggeredWorkflow(nodeType: TriggerNodeType, payload: IPortsData) {
        const workflows = WorkflowService.getInstance().getWorkflows();

        const result: Array<Workflow> = [];

        for (const workflow of workflows.data) {
            for (const nodeConfiguration of workflow.scope) {
                const nodeMetaType = nodeConfiguration.getNodeReference();

                if ((nodeMetaType.nodeType === 'trigger' && nodeMetaType._hid.toString() === nodeType.metaData._hid.toString()) === false) {
                    continue;
                }
                if (await nodeType.onTriggerCheck(payload, nodeConfiguration.data.configurationData) === false) {
                    continue;
                }
                result.push(workflow);
                break;
            }
        }
        
        return result;
    }

    /**
     * Triggers all workflows containing the passed NodeType
     *
     * @example trigger(DevelopTestNode, {name: 'Justin'}, user);
     *
     * @template T
     * @param {C<T>} NodeType
     * @param {Parameters<T['process']>[0]} payload
     * @param {User} user
     * @memberof WorkflowTriggerService
     */
    public async trigger<T extends TriggerNodeType>(TriggerNodeTypeInstance: C<T>, payload: Parameters<T['process']>[0], user: User) {
        const nodeType = new TriggerNodeTypeInstance();

        if (nodeType?.metaData?._hid === undefined || !(nodeType?.metaData?._hid instanceof HerpId)) {
            throw new Error(`The NodeType '${TriggerNodeTypeInstance.name}' misses the attribute metaData._hid`);
        }

        const workflows = await this._findTriggeredWorkflow(nodeType, payload);

        for (const workflow of workflows) {
            await JobService.getInstance().createJob(workflow, user, nodeType, payload);
            // run job right after
        }

        // @todo this should be triggerd via events and here.
        await RunnerService.getInstance().execute();
    }
}

export default WorkflowTriggerService;
