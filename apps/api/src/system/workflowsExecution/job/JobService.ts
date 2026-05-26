
import type { IPortsData } from '../../workflows/IWorkflow.js';
import type { IJob } from './Job.js';
import type TriggerNodeType from '../../workflows/nodes/nodeTypes/TriggerNodeType.js';
import MongoAdapter from '../../../adapters/MongoAdapter.js';
import BaseCollection from '../../fields/BaseCollection.js';
import ReferenceValue from '../../fields/fields/ReferenceValue.js';
import FilterService from '../../filters/FilterService.js';
import User from '../../user/User.js';
import Workflow from '../../workflows/Workflow.js';
import Job from './Job.js';
import JobSchema from './JobSchema.js';

export type JobStartPayload = BaseCollection;

/**
 * A service which handles all operations about Jobs
 *
 * @class JobService
 */
class JobService {
    private static instance: JobService;
    private _schema = new JobSchema();
    private readonly _collectionName = 'workflow__jobs';

    private constructor() {}

    public static getInstance(): JobService {
        if (!JobService.instance) {
            JobService.instance = new JobService();
        }

        return JobService.instance;
    }

    public async init() {
        await MongoAdapter.getInstance().createSchema(this._collectionName, this._schema);
    }


    /**
     * Creates a new Job for execution
     *
     * @param {Workflow} workflow
     * @param {User} user
     * @param {HerpId} nodeTypeId
     * @param {IJobData} jobData
     * @return {*}  {Promise<void>}
     * @memberof JobService
     */
    public async createJob(workflow: Workflow, user: User, triggerNode: TriggerNodeType, jobData: IPortsData): Promise<Job> {
        const triggerNodeType = workflow.scope.find((node) => {
            return node.nodeReference.toString() === triggerNode.metaData._hid.toString();
        });

        const data: IJob = {
            bundle: 'workflow',
            type: 'job',
            workflowId: new ReferenceValue(workflow.id.toString()),
            priority: 1,
            progress: 0,
            jobData: triggerNode.convertJobData(jobData),
            triggerNodeTypeId: triggerNodeType._hid.toString(),
            status: 'pending',
            logs: [],
            createdBy: new ReferenceValue(user.id.toString()),
            createdAt: new Date(),
            updatedBy: new ReferenceValue(user.id.toString()),
            updatedAt: new Date(),
        };

        const job = this._schema.build(data);
        await MongoAdapter.getInstance().createDocument(this._collectionName, job);
        return job;
    }

    /**
     * Updates and saves Job to the database
     *
     * @param {Job} job
     * @memberof JobService
     */
    public async updateJob(job: Job): Promise<Job> {
        const changedJobData: IJob = {...job.getValuesSave(), updatedAt: new Date()};
        const changedJob = job.schema.build(changedJobData, job.getValuesSave());
        await MongoAdapter.getInstance().updateDocumentById(this._collectionName, job._hid.toString(), changedJob);
        return changedJob;
    }

    /**
     * Returns all currently pending jobs
     *
     * @return {*}  {Promise<Array<Job>>}
     * @memberof JobService
     */
    public async getAllPendingJobs(): Promise<Array<Job>> {
        const filter = FilterService.getInstance().getFilterSchema(this._schema).build({fields: {status: {$eq: "pending"}}});
        const jobObjects = (await MongoAdapter.getInstance().findDocuments(this._collectionName, this._schema, {filter})) as IJob[];

        const jobs = jobObjects.map(async (job) => {
            return new JobSchema().build(job);
        });

        const final = await Promise.all(jobs);

        return final;
    }
}

export default JobService;
