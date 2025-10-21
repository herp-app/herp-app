import { consoleError, consoleLog } from '../../utils/helper.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import NodeConfiguration from '../../workflows/nodes/nodeConfiguration/NodeConfiguration.js';
import Job from '../job/Job.js';
import type { JobStartPayload } from '../job/JobService.js';
import Scope from '../scope/Scope.js';

type RunnerOptions = {
    timeout?: number;
};

/**
 * A Runner is responsible for executing a job
 *
 * @export
 * @class Runner
 */
export default class Runner {
    private _scope: Scope;
    private _timeoutWatcher: NodeJS.Timeout;

    
    constructor(nodeConfiguration: Array<NodeConfiguration>, public job: Job, private _options?: RunnerOptions) {
        this._scope = new Scope({
            nodeConfiguration, 
            job, 
            isDoneCallback: async () => {
                await this.done();
            },
        });
    }

    public async init() {
        await this._scope.init();
    }

    public get isBusy() : boolean {
        return !this._scope.isDone;
    }

    /**
     * Starts execution of the job in the Runner
     *
     * @param {HerpId} nodeId
     * @param {JobStartPayload} data
     * @memberof Runner
     */
    public start(nodeId: HerpId, data: JobStartPayload ) {
        try {
            this._scope.start(nodeId, data);
            this._timeoutWatcher = setTimeout(
                () => { this._onTimeout(); }, 
                this._options.timeout ? this._options.timeout * 1000 : 4000
            );
        } catch (error) {
            this.job.setStatus('failed');
            consoleError(error);
        }
    }

    private async _onTimeout() {
        if (["pending", "running"].indexOf(this.job.status) >= 0) {
            this._scope.fail();
            await this.job.logError({
                callPath: "root",
                message: "Timeout of job exceeded",
                nodeId: "root",
            });
        }
    }

    /**
     * Help method to log to the console
     *
     * @param {string} message
     * @memberof Runner
     */
    public log(message: string) {
        consoleLog(message);
    }

    private async done() {
        await this.job.setStatus("done");
    }
}
