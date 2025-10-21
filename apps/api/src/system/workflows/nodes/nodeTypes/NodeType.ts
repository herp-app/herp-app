import type { ISchema } from '../../../schemas/ISchema.js';
import type { IPortsData } from '../../IWorkflow.js';
import type { INodeConfiguration } from '../nodeConfiguration/NodeConfiguration.js';
import type { INodeTypeMeta } from './NodeTypeMeta.js';
import BaseCollection from '../../../fields/BaseCollection.js';
import Schema from '../../../schemas/Schema.js';
import HerpId from '../../../utils/idProvider/IdProvider.js';
import Job from '../../../workflowsExecution/job/Job.js';
import Scope from '../../../workflowsExecution/scope/Scope.js';
import NodeConfiguration from '../nodeConfiguration/NodeConfiguration.js';
import NodeConfigurationSchema from '../nodeConfiguration/NodeConfigurationSchema.js';
import NodeTypeMeta from './NodeTypeMeta.js';

/**
 * The fundamental structure of every NodeType
 *
 * @export
 * @abstract
 * @class NodeType
 */
export default abstract class NodeType {
    // structural data
    public _hid: HerpId;
    public nodeConfiguration: NodeConfiguration;
    public abstract metaData: NodeTypeMeta;

    static meta: INodeTypeMeta;

    private _inputData: { [key: string]: BaseCollection } = {};
    private _outputData: { [key: string]: BaseCollection } = {};


    // procedural data
    private _callPaths: Array<Array<string>> = [];
    private _done: boolean = false;
    private _processStarted: boolean = false;
    protected _job: Job;
    public scope: Scope;

    

    constructor(nodeConfiguration: NodeConfiguration, job: Job) {
        this.nodeConfiguration = nodeConfiguration;
        // this._job = job;
    }

    public setConfiguration(nodeConfiguration: NodeConfiguration | INodeConfiguration) {
        if (nodeConfiguration instanceof NodeConfiguration) {
            this.nodeConfiguration = nodeConfiguration;
        } else {
            this.nodeConfiguration = new NodeConfigurationSchema().build(nodeConfiguration);
        }
    }


    public async getInputSchema(): Promise<ISchema> {
        return {
           ...this.metaData.staticInputs,
        }
    }

    public async getOutputSchema(): Promise<ISchema> {
        return {
           ...this.metaData.staticInputs,
        }
    }





    // OLD IMPLEMENTATION


    public get isDone(): boolean {
        return this._done;
    }

    /**
     * Starts execution of the NodeType
     *
     * @private
     * @memberof NodeType
     */
    private _start() {
        if (this._processStarted || this.isDone) {
            return;
        }
        this._processStarted = true;
        this.beforeProcess();
        const output = this.process(this._inputData, this.nodeConfiguration.data.configurationData);
        output.then(async (value) => {
            if (value instanceof Object) {
                this._outputData = value;
            }
            await this.log("Done");
            this.done();
        }).catch(async (e) => {
            await this.logError("The execution of a microservice failed", JSON.stringify(e));
            this.done();
        });
    }

    /**
     * Returns true if all data on the inputs are complete
     *
     * @return {*}  {boolean}
     * @memberof NodeType
     */
    private _checkDataComplete(): boolean {
        for (const [port, input] of Object.entries(this.metaData.staticInputs)) {
            if (this._inputData[port] === undefined) {
                const data = this._requestDataFromNode(port);
                // When no data is available means that the other node is not ready yet to send input data.
                if (!data) {
                    return false;
                }

                if (!this._validateData(port, data)) {
                    return false;
                }
                this._inputData[port] = data;
                
                if (this._inputData[port] === undefined) {
                    return false;
                }
            }
        }
        return true;
    }

    /**
     * validates input port
     *
     * @private
     * @param {string} port
     * @param {BaseCollection} data
     * @memberof NodeType
     */
    private _validateData(port: string, data: BaseCollection): boolean {
        const schema = new Schema('NodeInput').load(this.metaData.staticInputs);
        try {
            schema.build(data.getValuesSave());
            return true;
        } catch (error) {
            this.logError(`${this.metaData.name} | Error on Port: ${port} \n ${error}`);
            return false;
        }
    }

    /**
     * Makes a request to the scope for requesting data of a node which is connected specified to the (input) port
     *
     * @private
     * @param {string} destinationPort
     * @return {*}  {BaseCollection}
     * @memberof NodeType
     */
    private _requestDataFromNode(destinationPort: string): BaseCollection {
        // const NodePortMeta = this.nodeConfiguration.from.find((config) => config.destination === destinationPort);
        // if (NodePortMeta === undefined) {
        //     return;
        // }
        // const id = new HerpId(NodePortMeta.address.toString());
        // return this.scope.requestDataFromNode(id, NodePortMeta.source, this.getCallPath()) as BaseCollection;
        return;
    }

    /**
     * Sets the input value on the specified port
     * and calls process when NodeType is ready
     *
     * @param {string} port
     * @param {BaseCollection} data
     * @return {*}
     * @memberof NodeType
     */
    public setInputData(port: string, data: BaseCollection) {
        this.beforeInputValidation();
        if (this?.metaData?.staticInputs[port] === undefined) {
            this.logError(`Input '${port}' on ${this._hid} does not exist`);
            return;
        }

        // check if data for input is valid
        if (!this._validateData(port, data)) {
            return;
        }

        this._inputData[port] = data;
        if (this._checkDataComplete()) {
            this._start();
        }
    }

    /**
     * Returns the output value of the specified port
     *
     * @param {string} port
     * @return {*}
     * @memberof NodeType
     */
    public getOutputData(port: string) {
        if (this._outputData[port] !== undefined) {
            return this._outputData[port];
        }
        
        // Check if node already processed
        // if not try to process node to returning output port back to request.
        if (this._checkDataComplete()) {
            this._start();
        }

        return undefined;
    }

    /**
     * Sends information to next node if the node should run.
     * This is important for done checking. If a node should not run because of a if/else clause it will be tagged as false.
     * So no done checking of this node is relevant.
     *
     * @param {Array<string>} additionalCallPath
     * @memberof NodeType
     */
    public addCallPath(additionalCallPath: Array<string>) {
        this._callPaths.push(additionalCallPath);
        this._callPaths = this._callPaths.sort((a, b) => {
            if (a.length > b.length) {
                return 1;
            }
            return -1;
        });
    }

    /**
     * Returns the callPath array with the last pushed element to should run with the node id
     *
     * @return {*}  {Array<string>}
     * @memberof NodeType
     */
    public getCallPath(): Array<string> {
        return [...(this._callPaths.length > 0 ? this._callPaths[0] : []), this.nodeConfiguration._hid.toString()];
    }

    /**
     * Help method for logging to the job
     *
     * @protected
     * @param {string} message
     * @param {string} [data]
     * @memberof NodeType
     */
    protected async logError(message: string, data?: string) {
        let path = this.getCallPath();
        path.pop();

        // await this._job.logError({
        //     callPath: path.join(' => '),
        //     message,
        //     nodeId: this.nodeConfiguration._hid.toString() ,
        //     data: typeof data !== "string" ? JSON.stringify(data) : data,
        // });
    }

    /**
     * Help method for logging to the job
     *
     * @protected
     * @param {string} message
     * @param {string} [data]
     * @memberof NodeType
     */
    protected async log(message: string, data?: string) {
        let path = this.getCallPath();
        path.pop();

        // await this._job.log({
        //     callPath: path.join(' => '),
        //     message,
        //     nodeId: this.nodeConfiguration._hid.toString(),
        //     data: typeof data !== "string" ? JSON.stringify(data) : data,
        // });
    }

    /**
     * Called when the NodeType is finished/done
     *
     * @private
     * @memberof NodeType
     */
    private done() {
        this._done = true;
        this.scope.checkDone();

        // this.nodeConfiguration.to.forEach((config) => {
        //     const id = new HerpId(config.address.toString());
        //     this.scope.sendDataToNode(id, config.destination, this._outputData[config.source], this.getCallPath());
        // });
    }

    /**
     * Sets the node to done even if it was not processed. This is called when a scope fails to prevent uncontrolled processing.
     *
     * @memberof NodeType
     */
    public forceDone() {
        this._done = true;
        this.scope.checkDone();
    }

    /**
     * This method contains the processing function of the respective NodeType
     *
     * @abstract
     * @param {object} input
     * @param {object} configuration
     * @return {*}  {(Promise<{ [key: string]: BaseCollection } | void>)}
     * @memberof NodeType
     */
    public abstract process(input: IPortsData, configuration: object): Promise<IPortsData | void>;

    /**************************
     *         Hooks           *
     **************************/
    /**
     * Will be called right after the constructor is finished
     *
     * @memberof NodeType
     */
    public async onInit() {}

    /**
     * Will be called every time a new input arrives and right before it gets validated
     *
     * @protected
     * @memberof NodeType
     */
    protected beforeInputValidation() {}

    /**
     * Will be called right before the process of the NodeType is called
     *
     * @protected
     * @memberof NodeType
     */
    protected beforeProcess() {}
}
