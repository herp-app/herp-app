import type { ITimeline } from "./Timeline.js";
import type { IListResponse } from "../utils/query/IQuery.js";
import { Query } from "mingo";
import Filter from "../filters/Filter.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Timeline from "./Timeline.js";
import TimelineSchema from "./TimelineSchema.js";
import SchemaService from "../schemas/SchemaService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";

/**
 * @file The timeline registry (`*.timeline.yml`): boots and reloads the documents, answers them by
 * hid, target and filter, and writes the designer's changes as `ensureTimeline` / `removeTimeline`
 * migrations. Their params are built from Timeline's registered descriptor (timeline.configType.ts).
 * An update also passes the values from before to `toParams`, so a count or a description that the
 * designer cleared leaves the yml. A cleared count gets the schema default at the next load. A
 * delete names the timeline's hid, so its config event carries it.
 */

/**
 * Manages timeline configuration documents (`*.timeline.yml`). Reads at boot
 * via ConfigurationService; all writes go through MigrationService
 * (ensureTimeline / removeTimeline) — ConfigurationDAO is read-only here.
 */
class TimelineConfigService {
    private static instance: TimelineConfigService;

    private _timelines: Array<Timeline> = [];

    public static getInstance(): TimelineConfigService {
        if (!TimelineConfigService.instance) {
            TimelineConfigService.instance = new TimelineConfigService();
        }
        return TimelineConfigService.instance;
    }

    private constructor() {}

    /**
     * Rebuild the timelines from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this._timelines], () => this.init());
    }

    public async init() {
        const systemTimelines = SystemConfigurationService.getInstance().getConfigurationsByType("timeline");
        for (const configuration of systemTimelines) {
            const schema = new TimelineSchema();
            schema.protectFields(configuration.protectedFields);
            this._timelines.push(schema.build(configuration.configuration as ITimeline));
        }

        const configTimelines = await ConfigurationService.getInstance().getConfigurationsByType("timeline");
        for (const configuration of configTimelines) {
            await setConfiguration<ITimeline, TimelineSchema, Timeline>(
                configuration as ITimeline,
                new TimelineSchema(),
                this._timelines,
                t => t.name === configuration.name && t.bundle.toString() === configuration.bundle,
            );
        }
    }

    private _getBundleName(bundleHid: string): string {
        const bundle = BundleService.getInstance().getBundleById(bundleHid);
        if (!bundle) { throw new Error(`Bundle "${bundleHid}" not found`); }
        return bundle.name;
    }

    public async createTimeline(configuration: ITimeline, source: string = "system"): Promise<Timeline> {
        const schema = SchemaService.getInstance().getSchema("timeline");
        const newTimeline = schema.build(configuration);

        const exists = this._timelines.some(t => t.name === configuration.name && t.bundle.toString() === configuration.bundle);
        if (exists) {
            throw new Error(`The Timeline ${newTimeline.name} can not be created. It already exists.`);
        }

        this._timelines.push(newTimeline);
        const values = newTimeline.values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, source, `Create timeline ${values.name}`,
            [{ action: "ensureTimeline", params: ConfigTypeRegistry.getInstance().toParams("timeline", values, bundleName) }],
        );
        return newTimeline;
    }

    public async updateTimeline(id: string, configuration: ITimeline, source: string = "system"): Promise<Timeline> {
        const index = this._timelines.findIndex(t => t._hid.toString() === id);
        if (index < 0) {
            throw new Error(`The Timeline with the id ${id} does not exist.`);
        }

        const previous = this._timelines[index].values;
        this._timelines[index] = this._timelines[index].schema.build(configuration, previous);
        const values = this._timelines[index].values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, source, `Update timeline ${values.name}`,
            [{ action: "ensureTimeline", params: ConfigTypeRegistry.getInstance().toParams("timeline", values, bundleName, previous) }],
        );
        return this._timelines[index];
    }

    public async deleteTimeline(id: string, source: string = "system"): Promise<void> {
        const index = this._timelines.findIndex(t => t._hid.toString() === id);
        if (index < 0) {
            throw new Error(`The Timeline with the id ${id} does not exist.`);
        }
        const values = this._timelines[index].values;
        const bundleName = this._getBundleName(values.bundle.toString());
        await MigrationService.getInstance().createAndApplyMigration(
            bundleName, source, `Delete timeline ${values.name}`,
            // The hid rides along so the config event names it and the Resolver evicts it.
            [{ action: "removeTimeline", params: { _hid: values._hid.toString(), name: values.name, bundle: bundleName, bundleHid: values.bundle.toString() } }],
        );
        this._timelines.splice(index, 1);
    }

    public getTimelineById(id: string): Timeline | undefined {
        return this._timelines.find(t => t._hid.toString() === id);
    }

    /** The timeline config serving a given target entity (hid), if any. */
    public getTimelineByTarget(entityHid: string): Timeline | undefined {
        return this._timelines.find(t => t.target?.toString() === entityHid);
    }

    public getTimelines(args?: { filter?: Filter }): IListResponse<Timeline> {
        if (args?.filter) {
            const filter = args.filter.cloneValues();
            const query = new Query(filter.fields ?? {});
            // _values hold primitive hid strings — mingo `$eq` (e.g. on `target`)
            // matches directly.
            const docs = this._timelines.map(t => t.values);
            const byHid = new Map<string, Timeline>();
            for (const t of this._timelines) { byHid.set(t._hid.toString(), t); }
            const matched = query.find<ITimeline>(docs).all() as ITimeline[];
            const data: Timeline[] = [];
            for (const raw of matched) {
                if (!raw?._hid) { continue; }
                const t = byHid.get(String(raw._hid));
                if (t) { data.push(t); }
            }
            return { data, length: data.length };
        }
        return { data: this._timelines, length: this._timelines.length };
    }
}

export default TimelineConfigService;
