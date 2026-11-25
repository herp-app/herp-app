import type { IWorkflow } from "./Workflow.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import type { IWorkflowNode } from "herp-types";
import { WORKFLOW_MAX_CONTAINER_DEPTH } from "herp-types";
import { Query } from "mingo";
import Filter from "../filters/Filter.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Workflow from "./Workflow.js";
import WorkflowSchema from "./WorkflowSchema.js";
import SchemaService from "../schemas/SchemaService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
// Deferred use only (called inside create/update/delete) — the import cycle
// WorkflowTriggerService → WorkflowConfigService is safe at evaluation time.
import WorkflowTriggerService from "./engine/WorkflowTriggerService.js";
import TriggerStateStore from "./engine/TriggerStateStore.js";
import NodeTypeService from "./engine/NodeTypeService.js";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";
import { consoleError } from "../utils/helper.js";
import { matchesFreeText } from "../utils/query/QueryUtils.js";

/**
 * @file The workflow registry (`*.workflow.yml`): boots and reloads the documents, answers them by
 * hid, name and filter, gates a save (cron schedules, the container graph, each node's configuration)
 * and writes the designer's changes as `ensureWorkflow` / `removeWorkflow` migrations, arming and
 * disarming the triggers around them; the params of a create and an update are built from Workflow's
 * registered descriptor (workflow.configType.ts), and an update hands it the description before, so
 * a description cleared in the designer leaves the yml.
 */

/**
 * @file Workflow configuration documents (`*.workflow.yml`): boot-time loading, CRUD through
 * MigrationService and the save-time gates (cron schedules, the container graph of nested loops,
 * per-node config validation).
 */

/**
 * Manages workflow configuration documents (`*.workflow.yml`). Reads at boot
 * via ConfigurationService; all writes go through MigrationService
 * (ensureWorkflow / removeWorkflow) — ConfigurationDAO is read-only here.
 *
 * This app owns the configs only; job execution lives in the workflow
 * engine.
 */
class WorkflowConfigService {
    private static instance: WorkflowConfigService;

    private _workflows: Array<Workflow> = [];

    public static getInstance(): WorkflowConfigService {
        if (!WorkflowConfigService.instance) {
            WorkflowConfigService.instance = new WorkflowConfigService();
        }
        return WorkflowConfigService.instance;
    }

    private constructor() {}

    /**
     * Rebuild the workflows from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this._workflows], () => this.init());
    }

    public async init() {
        const systemWorkflows = SystemConfigurationService.getInstance().getConfigurationsByType("workflow");
        for (const configuration of systemWorkflows) {
            const schema = new WorkflowSchema();
            schema.protectFields(configuration.protectedFields);
            this._workflows.push(schema.build(configuration.configuration as IWorkflow));
        }

        const configWorkflows = await ConfigurationService.getInstance().getConfigurationsByType("workflow");
        for (const configuration of configWorkflows) {
            await setConfiguration<IWorkflow, WorkflowSchema, Workflow>(
                configuration as IWorkflow,
                new WorkflowSchema(),
                this._workflows,
                w => w.name === configuration.name && w.bundle.toString() === configuration.bundle,
            );
        }
    }

    private _getBundleName(bundleHid: string): string {
        const bundle = BundleService.getInstance().getBundleById(bundleHid);
        if (!bundle) { throw new Error(`Bundle "${bundleHid}" not found`); }
        return bundle.name;
    }

    public async createWorkflow(configuration: IWorkflow, source: string = "system"): Promise<Workflow> {
        const schema = SchemaService.getInstance().getSchema("workflow");
        const newWorkflow = schema.build(configuration);

        const exists = this._workflows.some(w => w.name === configuration.name && w.bundle.toString() === configuration.bundle);
        if (exists) {
            throw new Error(`The Workflow ${newWorkflow.name} can not be created. It already exists.`);
        }

        // Reject invalid cron schedules BEFORE persisting: once in the yml,
        // the broken schedule would only surface as a boot-time log.
        WorkflowTriggerService.getInstance().validateScheduledTriggers(newWorkflow);
        this._validateContainerGraph(newWorkflow);
        this._validateNodeConfigs(newWorkflow);

        this._workflows.push(newWorkflow);
        const values = newWorkflow.values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, source, `Create workflow ${values.name}`,
            [{ action: "ensureWorkflow", params: ConfigTypeRegistry.getInstance().toParams("workflow", values, bundleName) }],
        );
        // Arm cron/scheduled-query triggers of the new workflow right away
        // (re-registration replaces; removed triggers stay as dead cron jobs
        // until restart — known limitation, see syncScheduledTriggers).
        WorkflowTriggerService.getInstance().syncScheduledTriggers();
        return newWorkflow;
    }

    public async updateWorkflow(id: string, configuration: IWorkflow, source: string = "system"): Promise<Workflow> {
        const index = this._workflows.findIndex(w => w._hid.toString() === id);
        if (index < 0) {
            throw new Error(`The Workflow with the id ${id} does not exist.`);
        }

        const previous = this._workflows[index].values;
        const updated = this._workflows[index].schema.build(configuration, previous);
        // The yml is rebuilt in create mode at boot (init above); update mode
        // skips validating appended multiple-items, so gate on a create-mode
        // rebuild here — reject now instead of silently dropping the workflow
        // at the next start.
        updated.schema.build(updated.values);
        // Reject invalid cron schedules BEFORE persisting (see createWorkflow).
        WorkflowTriggerService.getInstance().validateScheduledTriggers(updated);
        this._validateContainerGraph(updated);
        this._validateNodeConfigs(updated);
        this._workflows[index] = updated;
        const values = this._workflows[index].values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, source, `Update workflow ${values.name}`,
            // A key the build dropped as cleared travels as null, so the yml loses it.
            [{ action: "ensureWorkflow", params: ConfigTypeRegistry.getInstance().toParams("workflow", values, bundleName, previous) }],
        );
        // Schedules may have changed — re-register (replaces armed crons).
        WorkflowTriggerService.getInstance().syncScheduledTriggers();
        return this._workflows[index];
    }

    public async deleteWorkflow(id: string, source: string = "system"): Promise<void> {
        const index = this._workflows.findIndex(w => w._hid.toString() === id);
        if (index < 0) {
            throw new Error(`The Workflow with the id ${id} does not exist.`);
        }
        const workflow = this._workflows[index];
        const values = workflow.values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, source, `Delete workflow ${values.name}`,
            [{ action: "removeWorkflow", params: { name: values.name, bundle: bundleName, bundleHid: values.bundle.toString() } }],
        );
        this._workflows.splice(index, 1);
        // Disarm the workflow's cron/scheduled-query triggers — a dead cron
        // handler would otherwise error-log "no longer exists" every tick
        // until restart.
        WorkflowTriggerService.getInstance().unregisterScheduledTriggers(workflow);
        // Garbage-collect the refire-guard rows (the hid is never reused).
        // Best-effort: a DB hiccup must not fail the config delete.
        try {
            await TriggerStateStore.getInstance().deleteForWorkflow(id);
        } catch (e) {
            consoleError(`Trigger-state cleanup for workflow ${id} failed`, e);
        }
    }

    /**
     * Container-graph gate (loop subgraphs, plan decision: containers, no
     * cycles; nesting since manufacturing phase 1). Rejects BEFORE
     * persisting, at every nesting level:
     *   - a `parent` referencing a node that does not exist, or a node whose
     *     type is not a loop container (unknown node types skip, like the
     *     per-node gates),
     *   - a cyclic parent chain,
     *   - containers nested deeper than WORKFLOW_MAX_CONTAINER_DEPTH levels
     *     (a top-level container is level 1) — empty ones included, they
     *     would fail as soon as they iterate,
     *   - trigger nodes inside a container (triggers never execute — a child
     *     trigger would silently never run and confuse the subgraph roots),
     *   - decorative nodes inside a container,
     *   - node types that can only complete by suspending (user tasks,
     *     delays): loop bodies never suspend, so they would always fail at
     *     runtime. Node types that MAY suspend (app nodes going async) pass —
     *     that stays a runtime decision,
     *   - edges crossing a container boundary, INCLUDING container ↔ child
     *     edges: control flow enters a container only through the container
     *     node itself; the runtime ignores such edges everywhere, so allowing
     *     them would only fake a semantic that does not exist.
     */
    private _validateContainerGraph(workflow: Workflow): void {
        const nodes = workflow.nodes;
        const byId = new Map(nodes.map(n => [n.id, n]));
        const parentIds = new Set(nodes.map(n => n.parent).filter((parent): parent is string => !!parent));
        const nodeTypes = NodeTypeService.getInstance();
        for (const node of nodes) {
            if (node.parent) {
                const container = byId.get(node.parent);
                if (!container) {
                    throw new Error(`Workflow "${workflow.name}": node "${node.id}" references the unknown container "${node.parent}"`);
                }
                const containerType = nodeTypes.getNodeType(container.nodeType);
                if (containerType && !containerType.container) {
                    throw new Error(`Workflow "${workflow.name}": node "${node.id}" is placed inside "${container.id}", `
                        + `which is not a loop container (node type "${container.nodeType}")`);
                }
                if (nodeTypes.isTrigger(node.nodeType)) {
                    throw new Error(`Workflow "${workflow.name}": trigger node "${node.id}" cannot be placed inside `
                        + `container "${node.parent}" — triggers only start workflows and never run in a loop body`);
                }
                if (nodeTypes.isDecorative(node.nodeType)) {
                    throw new Error(`Workflow "${workflow.name}": comment node "${node.id}" cannot be placed inside `
                        + `container "${node.parent}" — decorative nodes stay top-level`);
                }
                if (nodeTypes.getNodeType(node.nodeType)?.alwaysSuspends) {
                    throw new Error(`Workflow "${workflow.name}": node "${node.id}" cannot be placed inside container `
                        + `"${node.parent}" — it can only complete by suspending the job, and loop bodies never suspend`);
                }
            }
            // Depth: every container counts, empty ones and nodes acting as
            // a parent (unknown node types) included.
            if (nodeTypes.getNodeType(node.nodeType)?.container !== true && !parentIds.has(node.id)) { continue; }
            const chain = this._containerChain(workflow, node, byId);
            if (chain.length > WORKFLOW_MAX_CONTAINER_DEPTH) {
                throw new Error(`Workflow "${workflow.name}": container "${node.id}" is nested ${chain.length} levels deep `
                    + `(${chain.join(" > ")}) — loop containers can be nested at most ${WORKFLOW_MAX_CONTAINER_DEPTH} levels`);
            }
        }
        for (const edge of workflow.edges) {
            const fromParent = byId.get(edge.from)?.parent;
            const toParent = byId.get(edge.to)?.parent;
            if (fromParent !== toParent) { // both top level or siblings pass
                throw new Error(`Workflow "${workflow.name}": edge "${edge.from}" → "${edge.to}" crosses a container `
                    + `boundary (edges may only connect siblings inside the same container or top-level nodes)`);
            }
            // Decorative nodes are canvas annotations, not control flow.
            for (const end of [edge.from, edge.to]) {
                const nodeType = byId.get(end)?.nodeType;
                if (nodeType && nodeTypes.isDecorative(nodeType)) {
                    throw new Error(`Workflow "${workflow.name}": edge "${edge.from}" → "${edge.to}" touches the `
                        + `comment node "${end}" — decorative nodes take no connections`);
                }
            }
        }
    }

    /** The container chain of a node, outermost first and the node itself
     *  last (e.g. `positions > steps`). Throws on a cyclic parent chain;
     *  unknown parents end the chain (reported by the gate itself). */
    private _containerChain(workflow: Workflow, node: IWorkflowNode, byId: Map<string, IWorkflowNode>): string[] {
        const chain = [node.id];
        for (let current = byId.get(node.parent ?? ""); current; current = byId.get(current.parent ?? "")) {
            if (chain.includes(current.id)) {
                throw new Error(`Workflow "${workflow.name}": the container chain of node "${node.id}" forms a cycle `
                    + `(${[current.id, ...chain].join(" > ")})`);
            }
            chain.unshift(current.id);
        }
        return chain;
    }

    /**
     * Per-node save gates: every node type validates its own configured
     * nodes through the `validateConfig` hook (conditions readability,
     * entity/menu bindings, keyed triggers, End-node placement, …) — the
     * config service stays free of per-type knowledge. Unknown node types
     * skip: the designer renders them as unknown and the runtime fails
     * loudly when they are reached.
     */
    private _validateNodeConfigs(workflow: Workflow): void {
        for (const node of workflow.nodes) {
            NodeTypeService.getInstance().getNodeType(node.nodeType)?.validateConfig(node, workflow);
        }
    }

    public getWorkflowById(id: string): Workflow | undefined {
        return this._workflows.find(w => w._hid.toString() === id);
    }

    public getWorkflowByName(bundleHid: string, name: string): Workflow | undefined {
        return this._workflows.find(w => w.name === name && w.bundle.toString() === bundleHid);
    }

    public getWorkflows(args?: { filter?: Filter; q?: string }): IListResponse<Workflow> {
        if (args?.filter || args?.q) {
            const filter = args.filter?.cloneValues();
            const query = new Query(filter?.fields ?? {});
            const docs = this._workflows.map(w => w.values).filter(w => matchesFreeText(w, args.q));
            const byHid = new Map<string, Workflow>();
            for (const w of this._workflows) { byHid.set(w._hid.toString(), w); }
            const matched = query.find<IWorkflow>(docs).all() as IWorkflow[];
            const data: Workflow[] = [];
            for (const raw of matched) {
                if (!raw?._hid) { continue; }
                const w = byHid.get(String(raw._hid));
                if (w) { data.push(w); }
            }
            return { data, length: data.length };
        }
        return { data: this._workflows, length: this._workflows.length };
    }
}

export default WorkflowConfigService;
