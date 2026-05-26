import type { IValues } from '../../../fields/BaseCollection.js';
import type { ISchema } from '../../../schemas/ISchema.js';
import type { JobStartPayload } from '../../../workflowsExecution/job/JobService.js';
import type { IPortsData } from '../../IWorkflow.js';
import Schema from '../../../schemas/Schema.js';
import NodeType from './NodeType.js';

/**
 * The fundamental structure of every NodeType which is a trigger
 *
 * @export
 * @abstract
 * @class TriggerNodeType
 * @extends {NodeType}
 */
export default abstract class TriggerNodeType<Cnf extends IValues = IValues, Inp extends IValues = IValues> extends NodeType {
    /**
     * Will be called to check if the TriggerNodeType is triggered or not.
     * 
     * @abstract
     * @return {*}  {boolean} : true = is triggered
     * @memberof TriggerNodeType
     */
    public abstract onTriggerCheck(input: Parameters<this["process"]>[0], configuration: Parameters<this["process"]>[1]): Promise<boolean>; 


    /**
     * Converts JobData to JSON string
     *
     * @private
     * @param {IJobData} jobData
     * @return {*}  {string}
     * @memberof JobService
     */
    public convertJobData(jobData: IPortsData): string {
        const data = {};
        Object.entries(jobData).forEach(([key, value]) => {
            data[key] = {
                values: value.getValuesSave(),
                schemaName: value.schema.name,
                schemaDefinition: value.schema.getDefinition(),
            };
        });

        return JSON.stringify(data);
    }


    /**
     * Converts JSON string to JobData 
     *
     * @param {string} jobData
     * @return {*}  {Promise<JobStartPayload>}
     * @memberof JobService
     */
         public async parseJobData(jobData: string): Promise<JobStartPayload>  {
            const raw = JSON.parse(jobData) as {[key: string]: {values: IValues, schemaName: string, schemaDefinition: ISchema }};
            
            const data: JobStartPayload = new Schema("JobStartPayload").load(this.metaData.staticInputs).build(raw);
            return data;
        }
}
