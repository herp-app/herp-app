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
            debug: values.debug,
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

        this._workflows.push(newWorkflow);
        const values = newWorkflow.values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, source, `Create workflow ${values.name}`,
            [{ action: "ensureWorkflow", params: this._migrationParams(values, bundleName) }],
        );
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
        this._workflows[index] = updated;
        const values = this._workflows[index].values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, source, `Update workflow ${values.name}`,
            [{ action: "ensureWorkflow", params: this._migrationParams(values, bundleName) }],
        );
        return this._workflows[index];
    }

    public async deleteWorkflow(id: string, source: string = "system"): Promise<void> {
        const index = this._workflows.findIndex(w => w._hid.toString() === id);
        if (index < 0) {
            throw new Error(`The Workflow with the id ${id} does not exist.`);
        }
        const values = this._workflows[index].values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, source, `Delete workflow ${values.name}`,
            [{ action: "removeWorkflow", params: { name: values.name, bundle: bundleName, bundleHid: values.bundle.toString() } }],
        );
        this._workflows.splice(index, 1);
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
