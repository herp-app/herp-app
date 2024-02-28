import { IValues } from '../../../fields/BaseCollection';
import { ISchema } from '../../../schemas/ISchema';
import Schema from '../../../schemas/Schema';
import { JobStartPayload } from '../../../workflowsExecution/job/JobService';
import { IPortsData } from '../../IWorkflow';
import NodeType from './NodeType';

/**
 * The fundamental structure of every NodeType which is a trigger
 *
 * @export
 * @abstract
 * @class TriggerNodeType
 * @extends {NodeType}
 */
export default abstract class TriggerNodeType extends NodeType {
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
            
            const data: JobStartPayload = {};
            const promises = Object.entries(raw).map(async ([key, value]) => {
                const schema = new Schema(value.schemaName).load(value.schemaDefinition);
                data[key] = schema.build(value.values);
            });
    
            await Promise.all(promises);
            return data;
        }
}
