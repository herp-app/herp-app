import HerpId from "../../utils/idProvider/IdProvider.js";
import NodeTypeService from "../../workflows/nodes/nodeTypes/NodeTypeService.js";
import TriggerNodeType from "../../workflows/nodes/nodeTypes/TriggerNodeType.js";
import Workflow from "../../workflows/Workflow.js";
import JobService from "../job/JobService.js";
import Resolver from "../../resolver/Resolver.js";
import Runner from "./Runner.js";

/**
 * A service which handles all operations about Runner
 *
 * @class RunnerService
 */
class RunnerService {
    private _runnerList: Array<Runner> = [];
    private static instance: RunnerService;

    private constructor() {}

    public static getInstance(): RunnerService {
        if (!RunnerService.instance) {
            RunnerService.instance = new RunnerService();
        }

        return RunnerService.instance;
    }

    /**
     * Starts execution of Runner with pending Jobs
     *
     * @memberof RunnerService
     */
    public async execute() {
        const pendingJobs = await JobService.getInstance().getAllPendingJobs();
        for (const job of pendingJobs) {
            const workflow = await Resolver.resolve("Workflow", job.values.workflowId);
            
            const runner = new Runner(workflow.scope, job, { timeout: workflow.timeout});
            await runner.init();

            const triggerNode = workflow.scope.find((value, index) => value._hid.toString() === job.triggerNodeTypeId);
            const nodeClass = await NodeTypeService.getInstance().buildNodeTypeInstance(triggerNode, job);

            if (!(nodeClass instanceof TriggerNodeType)) {
                await job.logError({callPath: "", message: "No trigger node could be resolved", nodeId: ""});
                await job.setStatus("failed");
                return;
            }
            
            const jobData = await nodeClass.parseJobData(job.jobData);
            await runner.job.setStatus("running");
            runner.start(new HerpId(job.values.triggerNodeTypeId), jobData);
            this._runnerList.push(runner);
        }
    }

    /**
     * Cleans list of currently running Runner
     *
     * @memberof RunnerService
     */
    // public async runnerStatusUpdate() {
    //     this._runnerList = this._runnerList.filter(( runner ) => {
    //         if (runner.isBusy === false) {
    //             runner.job.setStatus("done");
    //         }

    //         return runner.isBusy === false;
    //     });
    // }
}

export default RunnerService;