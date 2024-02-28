import BaseCollection from '../../fields/BaseCollection';
import HerpId from '../../utils/idProvider/IdProvider';
import NodeConfiguration from '../../workflows/nodes/nodeConfiguration/NodeConfiguration';
import NodeType from '../../workflows/nodes/nodeTypes/NodeType';
import NodeTypeService from '../../workflows/nodes/nodeTypes/NodeTypeService';
import Job from '../job/Job';
import { JobStartPayload } from '../job/JobService';
import Runner from '../runner/Runner';

/**
 * A collection of NodeTypes which are connected with each other
 *
 * @export
 * @class Scope
 */
export default class Scope {
    
    private _nodeList: Map<string, NodeType>;
    private _isDone: boolean = false;

    constructor(private _nodeConfiguration: Array<NodeConfiguration>, private _job: Job, private isDoneCallback?: () => void) {

    } 

    public async init() {
        const nodeTypes = await Promise.all(this._nodeConfiguration.map(async (node) => {
            return await NodeTypeService.getInstance().buildNodeTypeInstance(node, this._job);
        }));

        // initialize nodes
        await Promise.all(nodeTypes.map(async (node) => { await node.onInit(); })).catch(e => {
            this._job.logError(e.message);
            this.fail();
        });
        
        this._nodeList = new Map(nodeTypes.map((node) => {
            return [node.nodeConfiguration._hid.toString(), node];
        }));
        this._nodeList.forEach((node) => {
            node.scope = this;
        });
    }

    public get isDone(): boolean {
        return this._isDone;
    }

    /**
     * Returns the NodeType with the specified id out of the node list inside the scope
     *
     * @private
     * @param {HerpId} id
     * @return {*}
     * @memberof Scope
     */
    private _getNode(id: HerpId) {
        const node = this._nodeList.get(id.toString());
        if (node === undefined) {
            throw new Error(`Scope Error: Can not find NodeType with the HerpID ${id}. Node does not exist.`);
        }
        return node;
    }

    /**
     * Starts execution of the first NodeType
     *
     * @param {HerpId} nodeId
     * @param {JobStartPayload} data
     * @memberof Scope
     */
    public start(nodeId: HerpId, data: JobStartPayload) {
        const node = this._getNode(nodeId);

        if (node.metaData.nodeType !== 'trigger') {
            this._job.logError({message: `Scope Error: NodeType with the HerpID ${nodeId}, is not a trigger.`, nodeId: node.metaData.name, callPath: 'root'});
        }

        Object.entries(data).forEach(([port, payload]) => {
            if (payload instanceof BaseCollection) {
                this.sendDataToNode(node.nodeConfiguration._hid, port, payload, ['root']);
            } else {
                this._job.logError({message: 'Missing Implementation for non BaseCollection payload to node port', nodeId: node.metaData.name, callPath: 'root'});
            }
        });

        // set all other triggers to done
        const otherTriggers = Array.from(this._nodeList.values()).filter(n => n.metaData.nodeType === 'trigger' && n._hid !== nodeId);
        for (const trigger of otherTriggers) {
            trigger.forceDone();
        }
    }

    /**
     * Sends data to the specified NodeType and Port
     *
     * @param {HerpId} toNode
     * @param {string} port
     * @param {BaseCollection} data
     * @param {Array<string>} callPath
     * @memberof Scope
     */
    public sendDataToNode(toNode: HerpId, port: string, data: BaseCollection, callPath: Array<string>) {
        const node = this._getNode(toNode);
        node.addCallPath(callPath);
        node.setInputData(port, data);
    }

    /**
     * Requests data from the specified NodeType and Port
     *
     * @param {HerpId} fromNode - ID of the node where data should come from
     * @param {string} sourcePort - The output port of the node where the data should be set. This is the source port of a connection
     * @param {Array<string>} callPath -  the order when the data request is called in chain
     * @return {*}  {BaseCollection}
     * @memberof Scope
     */
    public requestDataFromNode(fromNode: HerpId, sourcePort: string, callPath: Array<string>): BaseCollection {
        const node = this._getNode(fromNode);
        node.addCallPath(callPath);
        return node.getOutputData(sourcePort);
    }

    /**
     * Checks if all NodeType inside the scope are done
     *
     * @memberof Scope
     */
    public checkDone(): boolean {
        let statuesDone = true;
        for (const [key, node] of this._nodeList) {
            if (node.isDone === false) {
                statuesDone = false;
                break;
            }
        }

        if (statuesDone === true) {
            this._isDone = true;
            if (this.isDoneCallback) {
                this.isDoneCallback();
            }
        }
        return this._isDone;
    }

    public fail() {
        this._isDone = true;

        // When nodeList is populated tell every node that it is done...
        if (this._nodeList) {
            for (const [key, node] of this._nodeList) {
                node.forceDone();
            }
        }
    }
}
