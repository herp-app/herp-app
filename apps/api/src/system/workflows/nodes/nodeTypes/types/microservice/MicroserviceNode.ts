import NodeTypeMeta, { INodeTypeMeta } from '../../NodeTypeMeta';
import NodeType from '../../NodeType';
import NodeTypeMetaSchema from '../../NodeTypeMetaSchema';
import { IFieldString } from '../../../../../fields/fields/FieldString';
import { IValues } from '../../../../../fields/BaseCollection';
import axios from 'axios';
import ReferenceValue from '../../../../../fields/fields/ReferenceValue';
import { IPortsData } from '../../../../IWorkflow';
import * as Path from "path";
import Schema from '../../../../../schemas/Schema';

/**
 * NodeType for making a simple fetch request
 *
 * @export
 * @class FetchNode
 * @extends {NodeType}
 */
export default class MicroserviceNode extends NodeType {
    static meta: INodeTypeMeta = {
        _hid: 'NodeTypeMeta.61923fb7341d098c5ea2ede9',
        type: 'nodeTypeMeta',
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: 'MicroserviceNode',
        label: 'Fetches data from a microservice endpoint',
        nodeType: 'microservice',
        configurationSchema: {
            microservice: {
                type: 'field',
                fieldType: 'reference',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'microservice',
                label: 'Microservice',
                reference: {
                    type: "Microservice",
                }
            },
            endpointId: {
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'endpointId',
                label: 'Endpoint ID',
            } as IFieldString,
            configuration: {
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'configuration',
                label: 'Configuration',
                optional: true,
            }
        },
    };
    public metaData: NodeTypeMeta = new NodeTypeMetaSchema().build(MicroserviceNode.meta);

    public async onInit() {
        // // resolve microservices
        // const microservice = await (this.nodeConfiguration.configuration.microservice as ReferenceValue<"Microservice">).getPopulatedData();

        // if (!microservice.installed) {
        //     await this.logError(`Microservice ${microservice.label} is not installed. Please install service first before using it in workflows`);
        //     throw new Error(`Microservice ${microservice.label} is not installed. Please install service first before using it in workflows`);
        // }
        
        // const endpoint = microservice.endpoints.find(item => item._hid.toString() === this.nodeConfiguration.configuration.endpointId);

        // const newMetaData = {
        //     ...(this.metaData.getValuesSave() as INodeTypeMeta),
        // } as INodeTypeMeta;

        // // Set inputs and outputs based on the endpoints configuration!
        // if (endpoint.inputs) {
        //     newMetaData.inputs = endpoint.inputs;
        // }

        // if (endpoint.outputs) {
        //     newMetaData.outputs = endpoint.outputs;
        // }

        // this.metaData = this.metaData.schema.build(newMetaData, this.metaData.getValuesSave());
    }


    public async process(input: IPortsData, configuration: { microservice: ReferenceValue<"Microservice">, endpointId: string, configuration: IValues }) {
        // const microservice = await configuration.microservice.getPopulatedData();

        // const endpoint = microservice.endpoints.find(item => item._hid.toString() === this.nodeConfiguration.configuration.endpointId);

        // let postData: {[key: string]: IValues} = {};
        // for (const [port, data] of Object.entries(input)) {
        //     postData[port] = data.getValuesSave();
        // }

        // // add configuration to post data
        // if (endpoint.configuration) {
        //     const configurationSchema = new Schema("configuration").load(endpoint.configuration);
        //     const configurationBaseCollection = configurationSchema.build(configuration.configuration);
        //     postData.configuration = configurationBaseCollection.getValuesSave();
        // }

        // const result = await axios.post(
        //     `${microservice.host}${Path.join("/", endpoint.path)}`,
        //     postData,
        //     { timeout: endpoint.timeout ? endpoint.timeout : 1000 },
        // );

        // await this.log(`Executed microservice ${microservice.label} called endpoint: ${microservice.host}${Path.join("/", endpoint.path)}`);

        // let outputData = {};
        // for (const [port, iSchema] of Object.entries(endpoint.outputs)) {
        //     const baseCollection = new Schema(port).load(iSchema).build(result.data[port]);
        //     outputData[port] = baseCollection;
        // }

        // return outputData;
       
    }
}
