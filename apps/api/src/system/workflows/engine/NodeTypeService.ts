import type { INodeTypeDescriptor, INodeTypeMeta } from "./NodeType.js";
import { WorkflowNodeType, WorkflowTriggerNodeType } from "./NodeType.js";
import { AppNode } from "./nodes/AppNode.js";
import AppService from "../../apps/AppService.js";
import { consoleError, consoleLog } from "../../utils/helper.js";
import { DebugNode } from "./nodes/DebugNode.js";
import { DelayNode } from "./nodes/DelayNode.js";
import { ValueNode } from "./nodes/ValueNode.js";
import { ConvertNode } from "./nodes/ConvertNode.js";
import { VariablesNode } from "./nodes/VariablesNode.js";
import { LogMessageNode } from "./nodes/LogMessageNode.js";
import { FetchNode } from "./nodes/FetchNode.js";
import { FetchListNode } from "./nodes/FetchListNode.js";
import { CreateContentNode } from "./nodes/CreateContentNode.js";
import { CloneContentNode } from "./nodes/CloneContentNode.js";
import { UpdateContentNode } from "./nodes/UpdateContentNode.js";
import { DeleteContentNode } from "./nodes/DeleteContentNode.js";
import { AddAssetNode } from "./nodes/AddAssetNode.js";
import { NotifyNode } from "./nodes/NotifyNode.js";
import { NavigateUserNode } from "./nodes/NavigateUserNode.js";
import { EndWorkflowNode } from "./nodes/EndWorkflowNode.js";
import { NextNumberNode } from "./nodes/NextNumberNode.js";
import { ShowMessageNode } from "./nodes/ShowMessageNode.js";
import { SearchContentNode } from "./nodes/SearchContentNode.js";
import { FindReferencesNode } from "./nodes/FindReferencesNode.js";
import { NewListNode } from "./nodes/list/NewListNode.js";
import { AppendToListNode } from "./nodes/list/AppendToListNode.js";
import { RemoveFromListNode } from "./nodes/list/RemoveFromListNode.js";
import { CommentNode } from "./nodes/CommentNode.js";
import { AskUserInputNode } from "./nodes/AskUserInputNode.js";
import { ShowInformationNode } from "./nodes/ShowInformationNode.js";
import { ScanCodeNode } from "./nodes/ScanCodeNode.js";
import { CapturePhotoNode } from "./nodes/CapturePhotoNode.js";
import { ScanDocumentNode } from "./nodes/ScanDocumentNode.js";
import { IfNode } from "./nodes/IfNode.js";
import { SwitchNode } from "./nodes/SwitchNode.js";
import { ForEachNode } from "./nodes/ForEachNode.js";
import { WhileNode } from "./nodes/WhileNode.js";
import { ContentEventTrigger } from "./nodes/ContentEventTrigger.js";
import { ManualTrigger } from "./nodes/ManualTrigger.js";
import { MenuTrigger } from "./nodes/MenuTrigger.js";
import { MobileTrigger } from "./nodes/MobileTrigger.js";
import { ScanTrigger } from "./nodes/ScanTrigger.js";
import { StartedByWorkflowTrigger } from "./nodes/StartedByWorkflowTrigger.js";
import { StartWorkflowsNode } from "./nodes/StartWorkflowsNode.js";
import { CronTrigger } from "./nodes/CronTrigger.js";
import { ScheduledQueryTrigger } from "./nodes/ScheduledQueryTrigger.js";

/**
 * @file Registry of workflow node types: the core types (triggers incl. the mobile and scan
 * triggers and "started by another workflow", data nodes incl. find references, the list nodes new
 * list / add to list / remove from list and the user-task nodes ask user input, show information,
 * scan code, capture photo and scan document, flow nodes incl. "start other workflows" and utility
 * nodes) register at init, apps add theirs through the same
 * `register()` call; the designer reads their descriptors via `GET /api/workflows/nodeTypes`.
 */

/**
 * Registry of executable node types. Core types register here at init;
 * apps deliver additional descriptors at install time through the same
 * register() call.
 */
class NodeTypeService {
    private static instance: NodeTypeService;

    private _nodeTypes: Map<string, WorkflowNodeType> = new Map();

    public static getInstance(): NodeTypeService {
        if (!NodeTypeService.instance) {
            NodeTypeService.instance = new NodeTypeService();
        }
        return NodeTypeService.instance;
    }

    private constructor() {}

    public init(): void {
        for (const nodeType of [
            new ContentEventTrigger(),
            new ManualTrigger(),
            new MenuTrigger(),
            new MobileTrigger(),
            new ScanTrigger(),
            new StartedByWorkflowTrigger(),
            new CronTrigger(),
            new ScheduledQueryTrigger(),
            new DebugNode(),
            new DelayNode(),
            new ValueNode(),
            new ConvertNode(),
            new VariablesNode(),
            new LogMessageNode(),
            new FetchNode(),
            new FetchListNode(),
            new SearchContentNode(),
            new FindReferencesNode(),
            new NewListNode(),
            new AppendToListNode(),
            new RemoveFromListNode(),
            new CreateContentNode(),
            new CloneContentNode(),
            new UpdateContentNode(),
            new DeleteContentNode(),
            new AddAssetNode(),
            new NextNumberNode(),
            new NotifyNode(),
            new NavigateUserNode(),
            new EndWorkflowNode(),
            new ShowMessageNode(),
            new CommentNode(),
            new AskUserInputNode(),
            new ShowInformationNode(),
            new ScanCodeNode(),
            new CapturePhotoNode(),
            new ScanDocumentNode(),
            new IfNode(),
            new SwitchNode(),
            new ForEachNode(),
            new WhileNode(),
            new StartWorkflowsNode(),
        ]) {
            this.register(nodeType);
        }
    }

    public register(nodeType: WorkflowNodeType): void {
        if (this._nodeTypes.has(nodeType.meta.id)) {
            throw new Error(`Node type "${nodeType.meta.id}" is already registered`);
        }
        this._nodeTypes.set(nodeType.meta.id, nodeType);
    }

    public has(id: string): boolean {
        return this._nodeTypes.has(id);
    }

    /** Register one AppNode per app `node` endpoint from the
     *  app registry. Only INSTALLED apps get executable node types —
     *  a merely-registered app must never receive job data. Idempotent
     *  and refreshing: re-running (after every app installation) makes
     *  new nodes available and updates existing AppNode instances
     *  (host/port/schemas) without a restart. Same-id endpoints of DIFFERENT
     *  apps (app uniqueness is name+bundle, node ids are name-only)
     *  are logged loudly and keep the earlier registration. */
    public registerAppNodeTypes(): void {
        const serviceNodes: Array<AppNode> = [];
        for (const app of AppService.getInstance().getApps().data) {
            if (!app.installed) { continue; }
            const endpoints = app.endpoints ?? [];
            for (const endpoint of endpoints) {
                if (!endpoint.node?.path) { continue; }
                serviceNodes.push(new AppNode({
                    appHid: app._hid.toString(),
                    appName: app.name,
                    host: app.host,
                    port: app.port,
                    endpoint: endpoint.node,
                }));
            }
        }

        // Reconciling, not only additive: a node the new version dropped has to leave the palette,
        // or workflows keep offering — and POSTing to — a path the app no longer serves. Core
        // node types are never touched; only AppNode entries nobody offers any more go.
        const offeredIds = new Set(serviceNodes.map((node) => node.meta.id));
        for (const [id, nodeType] of [...this._nodeTypes]) {
            if (nodeType instanceof AppNode && !offeredIds.has(id)) {
                this._nodeTypes.delete(id);
                consoleLog(`Workflow node type "${id}" is no longer offered by its app — removed`);
            }
        }

        for (const serviceNode of serviceNodes) {
            const existing = this._nodeTypes.get(serviceNode.meta.id);
            if (existing && !(existing instanceof AppNode)) { continue; } // never shadow core node types
            if (existing instanceof AppNode && existing.appHid !== serviceNode.appHid) {
                consoleError(`Workflow node type collision: "${serviceNode.meta.id}" is provided by multiple apps `
                    + `(${existing.appHid} and ${serviceNode.appHid}; app uniqueness is name+bundle `
                    + `but node ids are name-only); keeping the earlier registration`);
                continue;
            }
            this._nodeTypes.set(serviceNode.meta.id, serviceNode);
        }
    }

    public getNodeType(id: string): WorkflowNodeType | undefined {
        return this._nodeTypes.get(id);
    }

    public getNodeTypeStrict(id: string): WorkflowNodeType {
        const nodeType = this._nodeTypes.get(id);
        if (!nodeType) { throw new Error(`Node type "${id}" is not registered`); }
        return nodeType;
    }

    public isTrigger(id: string): boolean {
        return this._nodeTypes.get(id) instanceof WorkflowTriggerNodeType;
    }

    /** Purely structural node types (comment boxes) — never scheduled. */
    public isDecorative(id: string): boolean {
        return this._nodeTypes.get(id)?.decorative === true;
    }

    public getNodeTypeMetaList(): INodeTypeMeta[] {
        return [...this._nodeTypes.values()].map(n => n.meta);
    }

    /** Full serializable descriptors for the designer (palette, forms,
     *  branch handles, pill discovery). */
    public getNodeTypeDescriptors(): INodeTypeDescriptor[] {
        return [...this._nodeTypes.values()].map(n => n.describe());
    }

    /** Test-only: reset the registry so init() can run per suite. */
    public clear(): void {
        this._nodeTypes.clear();
    }
}

export default NodeTypeService;
