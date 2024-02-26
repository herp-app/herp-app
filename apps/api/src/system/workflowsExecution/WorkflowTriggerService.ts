import User from '../user/User';
import HerpId from '../utils/idProvider/IdProvider';
import { IPortsData } from '../workflows/IWorkflow';
import TriggerNodeType from '../workflows/nodes/nodeTypes/TriggerNodeType';
import Workflow from '../workflows/Workflow';
import WorkflowService from '../workflows/WorkflowService';
import JobService from './job/JobService';
import RunnerService from './runner/RunnerService';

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

    private async _findTriggeredWorkflow(nodeType: TriggerNodeType, payload: IPortsData) {
        const workflows = WorkflowService.getInstance().getWorkflows();

        const result: Array<Workflow> = [];

        for (const workflow of workflows.data) {
            for (const nodeConfiguration of workflow.scope) {
                const nodeMetaType = nodeConfiguration.getNodeReference();

                if ((nodeMetaType.nodeType === 'trigger' && nodeMetaType._hid.toString() === nodeType.metaData._hid.toString()) === false) {
                    continue;
                }
                if (await nodeType.onTriggerCheck(payload, nodeConfiguration.configuration) === false) {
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
        await RunnerService.getInstance().execute();
    }
}

export default WorkflowTriggerService;
