import type { IWorkflow } from "./Workflow.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import { Query } from "mingo";
import Filter from "../filters/Filter.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Workflow from "./Workflow.js";
import WorkflowSchema from "./WorkflowSchema.js";
import SchemaService from "../schemas/SchemaService.js";
import { setConfiguration } from "../configurations/ConfigurationUtils.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
import MenuService from "../menu/MenuService.js";
import EntityService from "../entities/EntityService.js";
// Deferred use only (called inside create/update/delete) — the import cycle
// WorkflowTriggerService → WorkflowConfigService is safe at evaluation time.
import WorkflowTriggerService from "./engine/WorkflowTriggerService.js";
import TriggerStateStore from "./engine/TriggerStateStore.js";
import NodeTypeService from "./engine/NodeTypeService.js";
import { parseConditions } from "./engine/nodes/conditions.js";
import { consoleError } from "../utils/helper.js";

/**
 * Manages workflow configuration documents (`*.workflow.yml`). Reads at boot
 * via ConfigurationService; all writes go through MigrationService
 * (ensureWorkflow / removeWorkflow) — ConfigurationDAO is read-only here.
 *
 * This service owns the configs only; job execution lives in the workflow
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
        if (!bundle) throw new Error(`Bundle "${bundleHid}" not found`);
        return bundle.name;
    }

    private _migrationParams(values: IWorkflow, bundleName: string) {
        return {
            _hid: values._hid.toString(),
            name: values.name,
            bundle: bundleName,
            bundleHid: values.bundle.toString(),
            label: values.label,
            description: values.description,
            icon: values.icon,
            debug: values.debug,
            disabled: values.disabled,
            concurrency: values.concurrency,
            timeout: values.timeout,
            runAs: values.runAs?.toString(),
            nodes: values.nodes,
            edges: values.edges,
        };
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
        this._validateManualTriggers(newWorkflow);
        this._validateNodeConditions(newWorkflow);
        this._validateEntityBindings(newWorkflow);

        this._workflows.push(newWorkflow);
        const values = newWorkflow.values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, source, `Create workflow ${values.name}`,
            [{ action: "ensureWorkflow", params: this._migrationParams(values, bundleName) }],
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

        const updated = this._workflows[index].schema.build(configuration, this._workflows[index].values);
        // The yml is rebuilt in create mode at boot (init above); update mode
        // skips validating appended multiple-items, so gate on a create-mode
        // rebuild here — reject now instead of silently dropping the workflow
        // at the next start.
        updated.schema.build(updated.values);
        // Reject invalid cron schedules BEFORE persisting (see createWorkflow).
        WorkflowTriggerService.getInstance().validateScheduledTriggers(updated);
        this._validateContainerGraph(updated);
        this._validateManualTriggers(updated);
        this._validateNodeConditions(updated);
        this._validateEntityBindings(updated);
        this._workflows[index] = updated;
        const values = this._workflows[index].values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, source, `Update workflow ${values.name}`,
            [{ action: "ensureWorkflow", params: this._migrationParams(values, bundleName) }],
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
     * cycles). Rejects BEFORE persisting:
     *   - a `parent` referencing a node that does not exist,
     *   - nested containers (a child that itself has children),
     *   - trigger nodes inside a container (triggers never execute — a child
     *     trigger would silently never run and confuse the subgraph roots),
     *   - edges crossing a container boundary, INCLUDING container ↔ child
     *     edges: control flow enters a container only through the container
     *     node itself; the runtime ignores such edges everywhere, so allowing
     *     them would only fake a semantic that does not exist.
     */
    private _validateContainerGraph(workflow: Workflow): void {
        const nodes = workflow.nodes;
        const byId = new Map(nodes.map(n => [n.id, n]));
        for (const node of nodes) {
            if (!node.parent) continue;
            const container = byId.get(node.parent);
            if (!container) {
                throw new Error(`Workflow "${workflow.name}": node "${node.id}" references the unknown container "${node.parent}"`);
            }
            if (container.parent) {
                throw new Error(`Workflow "${workflow.name}": nested containers are not supported `
                    + `("${container.id}" is a child of "${container.parent}" and has child "${node.id}")`);
            }
            if (NodeTypeService.getInstance().isTrigger(node.nodeType)) {
                throw new Error(`Workflow "${workflow.name}": trigger node "${node.id}" cannot be placed inside `
                    + `container "${node.parent}" — triggers only start workflows and never run in a loop body`);
            }
            if (node.nodeType === "workflow/utility/end") {
                throw new Error(`Workflow "${workflow.name}": End node "${node.id}" cannot be placed inside `
                    + `container "${node.parent}" — terminating from a loop body is not supported`);
            }
            if (NodeTypeService.getInstance().isDecorative(node.nodeType)) {
                throw new Error(`Workflow "${workflow.name}": comment node "${node.id}" cannot be placed inside `
                    + `container "${node.parent}" — decorative nodes stay top-level`);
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
                if (nodeType && NodeTypeService.getInstance().isDecorative(nodeType)) {
                    throw new Error(`Workflow "${workflow.name}": edge "${edge.from}" → "${edge.to}" touches the `
                        + `comment node "${end}" — decorative nodes take no connections`);
                }
            }
        }
    }

    /**
     * Keyed-trigger gate (manual + menu): several triggers of one type are
     * only addressable via distinct `config.key` values (REST passes the key
     * as `trigger`, menu actions store it on the action). Rejects BEFORE
     * persisting: duplicate non-empty keys, and any keyless trigger as soon
     * as more than one of its type exists — otherwise the selection could
     * never be deterministic.
     */
    private _validateManualTriggers(workflow: Workflow): void {
        for (const [nodeTypeId, label] of [
            ["workflow/trigger/manual", "manual trigger"],
            ["workflow/trigger/menu", "menu trigger"],
        ] as const) {
            const triggers = workflow.nodes.filter(n => n.nodeType === nodeTypeId);
            const seen = new Map<string, string>(); // key → node id
            const keyless: string[] = [];
            for (const node of triggers) {
                const raw = ((node.config ?? {}) as { key?: unknown }).key;
                const key = typeof raw === "string" ? raw.trim() : "";
                if (key.length === 0) {
                    keyless.push(node.id);
                    continue;
                }
                const duplicate = seen.get(key);
                if (duplicate) {
                    throw new Error(`Workflow "${workflow.name}": ${label} nodes "${duplicate}" and "${node.id}" `
                        + `share the key "${key}" — keys must be distinct`);
                }
                seen.set(key, node.id);
            }
            if (triggers.length > 1 && keyless.length > 0) {
                throw new Error(`Workflow "${workflow.name}": several ${label}s require distinct keys — `
                    + `node(s) ${keyless.map(id => `"${id}"`).join(", ")} have none`);
            }
        }
    }

    /**
     * Conditions write gate: reject BEFORE persisting when a known
     * conditions-bearing node (If/While/scheduled-query trigger, Switch
     * cases) carries an unreadable conditions value. At runtime unreadable
     * conditions fail the node / fire nothing — this gate gives the author
     * the feedback at save time instead.
     */
    private _validateNodeConditions(workflow: Workflow): void {
        const reject = (nodeId: string, what: string): never => {
            throw new Error(`Workflow "${workflow.name}": node "${nodeId}" has invalid ${what} — `
                + "expected a Mongo-style filter object (or a JSON string of one)");
        };
        for (const node of workflow.nodes) {
            const config = (node.config ?? {}) as Record<string, unknown>;
            if (node.nodeType === "workflow/logic/if"
                || node.nodeType === "workflow/logic/while"
                || node.nodeType === "workflow/trigger/scheduledQuery") {
                if (parseConditions(config.conditions) === undefined) reject(node.id, "conditions");
            }
            if (node.nodeType === "workflow/logic/switch" && Array.isArray(config.cases)) {
                for (const item of config.cases as Array<Record<string, unknown> | undefined>) {
                    if (!item?.branch) continue;
                    if (parseConditions(item.conditions) === undefined) {
                        reject(node.id, `conditions in case "${String(item.branch)}"`);
                    }
                }
            }
        }
    }

    /**
     * Entity-binding gate: nodes referencing content by bundle/entity NAME
     * (data nodes, contentEvent/scheduledQuery triggers) must point at
     * bundles/entities that actually exist — reject BEFORE persisting so a
     * typo surfaces at save time instead of as a runtime node failure.
     * Values containing `{{` are expressions resolved at runtime and are
     * skipped; empty/missing values are allowed (other gates own those).
     */
    private _validateEntityBindings(workflow: Workflow): void {
        const boundNodeTypes = new Set([
            "workflow/data/create",
            "workflow/data/update",
            "workflow/data/delete",
            "workflow/data/fetch",
            "workflow/data/fetchList",
            "workflow/trigger/contentEvent",
            "workflow/trigger/scheduledQuery",
        ]);
        // Only non-empty plain strings WITHOUT an expression are checkable
        // at design time.
        const checkable = (value: unknown): value is string =>
            typeof value === "string" && value.length > 0 && !value.includes("{{");

        for (const node of workflow.nodes) {
            if (!boundNodeTypes.has(node.nodeType)) continue;
            const config = (node.config ?? {}) as { bundle?: unknown; entity?: unknown };
            const bundle = checkable(config.bundle) ? config.bundle : undefined;
            const entity = checkable(config.entity) ? config.entity : undefined;

            if (bundle !== undefined && !BundleService.getInstance().getBundleByName(bundle)) {
                throw new Error(`Workflow "${workflow.name}": node "${node.id}" references the unknown bundle "${bundle}"`);
            }
            if (entity === undefined) continue;
            if (bundle !== undefined) {
                if (!EntityService.getInstance().getEntityByName(bundle, entity)) {
                    throw new Error(`Workflow "${workflow.name}": node "${node.id}" references the unknown entity `
                        + `"${entity}" in bundle "${bundle}"`);
                }
            } else if (!EntityService.getInstance().getEntities().data.some(e => e.name === entity)) {
                // contentEvent allows an entity without a bundle — it still
                // has to exist somewhere.
                throw new Error(`Workflow "${workflow.name}": node "${node.id}" references the unknown entity "${entity}"`);
            }
        }

        // Search node: the nested type rows carry bundle/entity names too.
        for (const node of workflow.nodes) {
            if (node.nodeType !== "workflow/data/search") continue;
            const types = (node.config as { types?: unknown } | undefined)?.types;
            for (const row of Array.isArray(types) ? types : []) {
                const { bundle, entity } = (row ?? {}) as { bundle?: unknown; entity?: unknown };
                if (!checkable(bundle) || !checkable(entity)) continue;
                if (!EntityService.getInstance().getEntityByName(bundle, entity)) {
                    throw new Error(`Workflow "${workflow.name}": node "${node.id}" searches the unknown entity `
                        + `"${entity}" in bundle "${bundle}"`);
                }
            }
        }

        // Menu binding of the Navigate node — same design-time gate.
        for (const node of workflow.nodes) {
            if (node.nodeType !== "workflow/utility/navigate") continue;
            const menu = (node.config as { menu?: unknown } | undefined)?.menu;
            if (!checkable(menu)) continue;
            if (!MenuService.getInstance().getMenuById(menu)) {
                throw new Error(`Workflow "${workflow.name}": node "${node.id}" references the unknown menu "${menu}"`);
            }
        }
    }

    public getWorkflowById(id: string): Workflow | undefined {
        return this._workflows.find(w => w._hid.toString() === id);
    }

    public getWorkflowByName(bundleHid: string, name: string): Workflow | undefined {
        return this._workflows.find(w => w.name === name && w.bundle.toString() === bundleHid);
    }

    public getWorkflows(args?: { filter?: Filter }): IListResponse<Workflow> {
        if (args?.filter) {
            const filter = args.filter.cloneValues();
            const query = new Query(filter.fields ?? {});
            const docs = this._workflows.map(w => w.values);
            const byHid = new Map<string, Workflow>();
            for (const w of this._workflows) byHid.set(w._hid.toString(), w);
            const matched = query.find<IWorkflow>(docs).all() as IWorkflow[];
            const data: Workflow[] = [];
            for (const raw of matched) {
                if (!raw?._hid) continue;
                const w = byHid.get(String(raw._hid));
                if (w) data.push(w);
            }
            return { data, length: data.length };
        }
        return { data: this._workflows, length: this._workflows.length };
    }
}

export default WorkflowConfigService;
