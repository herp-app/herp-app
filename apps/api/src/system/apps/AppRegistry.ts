import type { IApp } from './model/App.js';
import type { IListResponse, IListSort } from '../utils/query/IQuery.js';
import _ from 'lodash';
import { Query } from 'mingo';
import App from './model/App.js';
import AppSchema from './model/AppSchema.js';
import AppInstanceSchema, { type AppInstance } from './model/AppInstanceSchema.js';
import AppError from './AppError.js';
import ConfigurationService from '../configurations/ConfigurationService.js';
import Filter from '../filters/Filter.js';
import { APP_INSTANCE_TYPE, hasAppInstanceFields, mergeAppRecord, persistApp, splitAppRecord, untrustedInstanceKeys } from './model/appInstance.js';
import { appOwnedHid } from './model/appOwnedHid.js';
import { appUserEmail } from './model/appUser.js';
import { consoleLog, consoleWarn } from '../utils/helper.js';
import { buildQueryParameters, matchesFreeText } from '../utils/query/QueryUtils.js';

/**
 * @file The list of app records the core knows. It is loaded at boot and kept correct at every
 * write, so it is never reloaded. AppService owns one registry and hands its records to the flows.
 *
 * An app is two configurations on disk: the record that travels with the configuration tree, and
 * the instance of this installation (host, container, ports) next to it. In memory both are one
 * record (see `model/appInstance.ts`).
 *
 * A running install can hold its install mark in memory only (`holdInstallMark`). While it is
 * held, every write of that record to disk keeps the values from before the mark. So a core that
 * dies during the install boots with the record as it was, and the install can run again.
 */

/**
 * A change to an app record: a value replaces, `null` clears. `null` is needed because a field
 * whose key is only missing keeps its stored value.
 */
export type AppRecordPatch = { [K in keyof IApp]?: IApp[K] | null };

/** The arguments of a list query over the apps. */
export interface IAppListQuery {
    limit?: number;
    skip?: number;
    sort?: IListSort;
    filter: Filter;
    q?: string;
}

export default class AppRegistry {
    private _apps: Array<App> = [];

    /** The install marks that are held in memory, by app hid, with the values the record had before. */
    private _heldInstallMarks: Map<string, AppRecordPatch> = new Map();

    /** Every app the core knows. The flows read and replace entries of this array. */
    public get all(): Array<App> {
        return this._apps;
    }

    /**
     * Loads the app records and their instances from the configuration. A record that is not
     * valid is skipped with a log line.
     */
    public async load(): Promise<void> {
        const configurationService = ConfigurationService.getInstance();
        const records = await configurationService.getConfigurationsByType('app');
        const instances = await configurationService.getConfigurationsByType(APP_INSTANCE_TYPE);
        for (const record of records) {
            const instance = instances.find((entry) => entry.name === record.name);
            const merged = mergeAppRecord(record, instance) as IApp;
            let app: App;
            try {
                app = new AppSchema().build(merged) as App;
            } catch (e) {
                consoleLog(`The configuration ${merged.name} is not valid`, e);
                continue;
            }
            for (const message of untrustedInstanceKeys(instance, app._hid.toString())) {
                consoleWarn(message);
            }
            const index = this._apps.findIndex((entry) => entry.name === merged.name && entry.bundle.toString() === merged.bundle.toString());
            if (index >= 0) {
                this._apps[index] = app;
            } else {
                this._apps.push(app);
            }
            // The record is written again in two cases: the schema completed it (a missing hid,
            // for example), or it is an old record that still holds its installation state in one
            // file. Then the two files on disk are clean without waiting for the next registration.
            if (!_.isEqual(merged, app.values) || hasAppInstanceFields(record)) {
                if (hasAppInstanceFields(record)) {
                    consoleLog(`Moving the installation state of app "${app.name}" into its ${APP_INSTANCE_TYPE} configuration`);
                }
                await persistApp(app.values);
            }
        }
    }

    /** The app with this hid, or undefined. */
    public find(id: string): App | undefined {
        return this._apps.find((app) => app._hid.toString() === id);
    }

    /** The app with this hid. Throws when the core does not know it. */
    public require(id: string): App {
        const app = this._apps.find((entry) => entry._hid.toString() === id.toString());
        if (!app) {
            throw new AppError('badData', 'This app is not yet registered.');
        }
        return app;
    }

    /** The apps as a list answer: all of them, or filtered, searched, sorted and paged. */
    public list(args?: IAppListQuery): IListResponse<App> {
        if (!args) {
            return { data: this._apps, length: this._apps.length };
        }
        const queryParams = buildQueryParameters({
            limit: args.limit,
            skip: args.skip,
            sort: args.sort,
            filter: args.filter,
        });
        const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : { fields: {}, _hid: "" };
        const query = new Query(filter.fields);
        const records = this._apps.map((app) => app.values).filter((record) => matchesFreeText(record, args.q));
        const count = query.find(records).count();

        const byHid = new Map<string, App>();
        for (const app of this._apps) {
            byHid.set(app._hid.toString(), app);
        }

        const page = query.find<IApp>(records)
            .sort(queryParams.sort)
            .skip(queryParams.skip)
            .limit(queryParams.limit)
            .all();

        const data: Array<App> = [];
        for (const record of page) {
            const app = record?._hid ? byHid.get(String(record._hid)) : undefined;
            if (app) {
                data.push(app);
            }
        }
        return { data, length: count };
    }

    /**
     * The app a user is the app user of, found by the address `<name>@herp.app`. None when two
     * records carry the name: an identity that is not unique is not guessed. Only the address is
     * compared here. Whether the user really is the user of that app is the caller's to check.
     */
    public findByUserEmail(email: string): App | undefined {
        if (!email) {
            return undefined;
        }
        const matches = this._apps.filter((app) => appUserEmail(app.name) === email);
        return matches.length === 1 ? matches[0] : undefined;
    }

    /**
     * The instance document of an app, by the hid of the instance. That hid is derived from the
     * hid of the app (appOwnedHid), so it is looked up over the apps as they are now. The document
     * is built from the record in memory, exactly as `persistApp` writes it.
     */
    public findInstance(instanceHid: string): AppInstance | undefined {
        const app = this.findByOwnedHid('AppInstance', instanceHid);
        return app ? new AppInstanceSchema().build(splitAppRecord(app.values).instance) : undefined;
    }

    /** The app that owns a document of this type (its instance or its settings) with this hid. */
    public findByOwnedHid(type: 'AppInstance' | 'AppSettings', ownedHid: string): App | undefined {
        const id = String(ownedHid);
        return this._apps.find((entry) => appOwnedHid(type, entry._hid.toString()) === id);
    }

    /** Changes the record of an app, in memory and on disk. */
    public async write(app: App, patch: AppRecordPatch): Promise<App> {
        const updated = this.setInMemory(app, patch);
        await this.persist(updated.values);
        return updated;
    }

    /**
     * Puts a finished record in the place of the one with the same hid, in memory and on disk.
     * For a flow that built the whole record itself, like the end of an install or an update.
     */
    public async replace(app: App): Promise<void> {
        const hid = app._hid.toString();
        const index = this._apps.findIndex((entry) => entry._hid.toString() === hid);
        if (index >= 0) {
            this._apps[index] = app;
        }
        await this.persist(app.values);
    }

    /**
     * Writes a record to disk. A held install mark stays off the disk: the record is written with
     * the values it had before the mark.
     */
    public persist(values: IApp): Promise<void> {
        const before = this._heldInstallMarks.get(String(values._hid ?? ''));
        if (!before) {
            return persistApp(values);
        }
        return persistApp(new AppSchema().build({ ...values, ...before } as IApp, values).values as IApp);
    }

    /**
     * Puts the install mark on the record in memory only. The disk keeps the values from before
     * until `releaseInstallMark` (see the top of this file).
     */
    public holdInstallMark(app: App, mark: AppRecordPatch): App {
        const before: AppRecordPatch = {};
        for (const field of Object.keys(mark)) {
            // The fields of the record have different value types, so TypeScript allows no
            // assignment through the key. The key comes from the patch, so the index is safe.
            (before as Record<string, unknown>)[field] = (app.values as Record<string, unknown>)[field] ?? null;
        }
        this._heldInstallMarks.set(app._hid.toString(), before);
        return this.setInMemory(app, mark);
    }

    /**
     * Ends the hold of an install mark. With `takeBack` the record in memory gets the values it
     * had before the mark again. Without it the caller writes the final record next.
     */
    public releaseInstallMark(id: string, takeBack: boolean): void {
        const app = this.require(id);
        const hid = app._hid.toString();
        const before = this._heldInstallMarks.get(hid);
        this._heldInstallMarks.delete(hid);
        if (takeBack && before) {
            this.setInMemory(app, before);
        }
    }

    /** Changes the record of an app in memory only. */
    private setInMemory(app: App, patch: AppRecordPatch): App {
        const updated = app.schema.build({ ...app.values, ...patch } as IApp, app.values);
        const index = this._apps.findIndex((entry) => entry._hid.toString() === app._hid.toString());
        if (index >= 0) {
            this._apps[index] = updated;
        }
        return updated;
    }
}
