import type { IValues } from '../../fields/BaseCollection.js';
import BaseCollection from '../../fields/BaseCollection.js';
import ReferenceValue from '../../fields/fields/ReferenceValue.js';
import { consoleError, consoleLog, consoleWarn } from '../../utils/helper.js';
import JobSchema from './JobSchema.js';
import JobService from './JobService.js';

interface ILogData {
    message: string;
    callPath: string;
    nodeId: string;
    data?: any;
}

interface IJobLog {
    type: 'success' | 'info' | 'warning' | 'error' | 'paused' | 'needInteraction';
    message: string;
    callPath: string;
    nodeId: string;
    data?: any;
}

export interface IJob extends IValues {
    type: 'job';
    bundle: 'workflow';

    workflowId: ReferenceValue<"Workflow">;
    priority: number;
    progress: number;
    status: 'done' | 'pending' | 'failed' | 'running';
    jobData: string;
    triggerNodeTypeId: string;
    start?: Date;
    end?: Date;
    logs: Array<IJobLog>;
    createdBy: ReferenceValue<"User">;
    createdAt: Date;
    updatedBy: ReferenceValue<"User">;
    updatedAt: Date;
}

/**
 * Contains all the data and the schema of a Job
 *
 * @export
 * @class Job
 * @extends {BaseCollection}
 */
export default class Job extends BaseCollection {
    declare protected _schema: JobSchema;
    declare protected _values: IJob;
    public get values(): IJob {
        return this._values;
    }

    private _type: IJob['type'];
    private _bundle: IJob['bundle'];
    private _workflowId: IJob['workflowId'];
    private _priority: IJob['priority'];
    private _progress: IJob['progress'];
    private _status: IJob['status'];
    private _jobData: string;
    private _triggerNodeTypeId: IJob['jobData'];
    private _start?: IJob['start'];
    private _end?: IJob['end'];
    private _logs: IJob['logs'];
    private _createdBy: IJob['createdBy'];
    private _createdAt: IJob['createdAt'];
    private _updatedBy: IJob['updatedBy'];
    private _updatedAt: IJob['updatedAt'];

    public get type() { return this._type; }
    public get bundle() { return this._bundle; }
    public get workflowId() { return this._workflowId; }
    public get priority() { return this._priority; }
    public get progress() { return this._progress; }
    public get status() { return this._status; }
    public get jobData() { return this._jobData; }
    public get triggerNodeTypeId() { return this._triggerNodeTypeId; }
    public get start() { return this._start; }
    public get end() { return this._end; }
    public get logs() { return this._logs; }
    public get createdBy() { return this._createdBy; }
    public get createdAt() { return this._createdAt; }
    public get updatedBy() { return this._updatedBy; }
    public get updatedAt() { return this._updatedAt; }

    constructor(values: IJob, schema: JobSchema) {
        super(values, schema);
        this._updateJobValues(values);   
    }

    private _updateJobValues (values: IJob) {
        this._values = values;
        this._type = values.type;
        this._bundle = values.bundle;
        this._workflowId = values.workflowId;
        this._priority = values.priority;
        this._progress = values.progress;
        this._status = values.status;
        this._triggerNodeTypeId = values.triggerNodeTypeId;
        this._start = values.start;
        this._end = values.end;
        this._logs = values.logs ? values.logs : [];
        this._createdBy = values.createdBy;
        this._createdAt = values.createdAt;
        this._updatedBy = values.updatedBy;
        this._updatedAt = values.updatedAt;
        this._jobData = values.jobData;
    }

    public get schema(): JobSchema {
        return this._schema;
    }

    getValuesSave(): IJob {
        return super.getValuesSave() as IJob;
    }

    private async _saveJob() {
        await JobService.getInstance().updateJob(this);
    }

    private async _logFunction(
        logFunction: Function,
        type: IJobLog['type'],
        log: ILogData,
    ) {
        if (log.data !== undefined) {
            logFunction.call('WORKFLOW JOB ', this._hid.toString(), '[' + log.callPath + ' =>  ' + log.nodeId + ']', log.message, log.data);
        } else {
            logFunction.call('WORKFLOW JOB ', this._hid.toString(), '[' + log.callPath + ' =>  ' + log.nodeId + ']', log.message);
        }
        this.logs.push({
            ...log,
            type: type,
        });
        await this._saveJob();
    }

    /**
     * Logs as info
     *
     * @param {ILogData} log
     * @memberof Job
     */
    public async logInfo(log: ILogData) {
        await this._logFunction(consoleLog, 'info', log);
    }

    /**
     * Simple logging
     *
     * @param {ILogData} log
     * @memberof Job
     */
    public async log(log: ILogData) {
        await this._logFunction(consoleLog, 'success', log);
    }

    /**
     * Logs as warning
     *
     * @param {ILogData} log
     * @memberof Job
     */
    public async logWarning(log: ILogData) {
        await this._logFunction(consoleWarn, 'warning', log);
    }

    /**
     * Logs as error
     *
     * @param {ILogData} log
     * @memberof Job
     */
    public async logError(log: ILogData) {
        await this._logFunction(consoleError, 'error', log);
        await this.setStatus("failed");
    }

    public async setStatus(status: IJob["status"]) {
        this._status = status;
        this._values.status = status;
        await this._saveJob();
    }
}
