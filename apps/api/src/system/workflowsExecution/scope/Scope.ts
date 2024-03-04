import BaseCollection from '../../fields/BaseCollection';
import HerpId from '../../utils/idProvider/IdProvider';
import NodeConfiguration from '../../workflows/nodes/nodeConfiguration/NodeConfiguration';
import NodeType from '../../workflows/nodes/nodeTypes/NodeType';
import NodeTypeService from '../../workflows/nodes/nodeTypes/NodeTypeService';
import Job from '../job/Job';
import { JobStartPayload } from '../job/JobService';
import Runner from '../runner/Runner';

type ScopeProps = {
    nodeConfiguration: Array<NodeConfiguration>;
    job: Job;
    isDoneCallback?: () => void;
}


/**
 * A collection of NodeTypes which are connected with each other
 *
 * @export
 * @class Scope
 */
export default class Scope {
    
    private _nodeList: Map<string, NodeType>;
    private _isDone: boolean = false;
    private _nodeConfiguration: ScopeProps["nodeConfiguration"];
    private _job: ScopeProps["job"];
    private _isDoneCallback: ScopeProps["isDoneCallback"];

    constructor(props: ScopeProps) {
        this._nodeConfiguration = props.nodeConfiguration;
        this._job = props.job;
        this._isDoneCallback = props.isDoneCallback;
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
                // Set data to Kontext
                // this.sendDataToNode(node.nodeConfiguration._hid, port, payload, ['root']);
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
            if (this._isDoneCallback) {
                this._isDoneCallback();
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
