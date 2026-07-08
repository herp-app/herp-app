import type { INodeTypeDescriptor, INodeTypeMeta } from "./NodeType.js";
import { WorkflowNodeType, WorkflowTriggerNodeType } from "./NodeType.js";
import { DebugNode } from "./nodes/DebugNode.js";
import { DelayNode } from "./nodes/DelayNode.js";
import { ValueNode } from "./nodes/ValueNode.js";
import { VariablesNode } from "./nodes/VariablesNode.js";
import { FetchNode } from "./nodes/FetchNode.js";
import { CreateContentNode } from "./nodes/CreateContentNode.js";
import { UpdateContentNode } from "./nodes/UpdateContentNode.js";
import { DeleteContentNode } from "./nodes/DeleteContentNode.js";
import { NotifyNode } from "./nodes/NotifyNode.js";
import { AskUserInputNode } from "./nodes/AskUserInputNode.js";
import { IfNode } from "./nodes/IfNode.js";
import { SwitchNode } from "./nodes/SwitchNode.js";
import { ContentEventTrigger } from "./nodes/ContentEventTrigger.js";
import { ManualTrigger } from "./nodes/ManualTrigger.js";

/**
 * Registry of executable node types. Core types register here at init;
 * services deliver additional descriptors at install time (Phase 5) through
 * the same register() call.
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
            new DebugNode(),
            new DelayNode(),
            new ValueNode(),
            new VariablesNode(),
            new FetchNode(),
            new CreateContentNode(),
            new UpdateContentNode(),
            new DeleteContentNode(),
            new NotifyNode(),
            new AskUserInputNode(),
            new IfNode(),
            new SwitchNode(),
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

    public getNodeType(id: string): WorkflowNodeType | undefined {
        return this._nodeTypes.get(id);
    }

    public getNodeTypeStrict(id: string): WorkflowNodeType {
        const nodeType = this._nodeTypes.get(id);
        if (!nodeType) throw new Error(`Node type "${id}" is not registered`);
        return nodeType;
    }

    public isTrigger(id: string): boolean {
        return this._nodeTypes.get(id) instanceof WorkflowTriggerNodeType;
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
