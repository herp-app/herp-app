import type { IValues } from '../../fields/BaseCollection.js';
import type { IApp } from './App.js';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import EventLogService from '../../eventLogs/EventLogService.js';
import { appOwnedHid } from './appOwnedHid.js';

/**
 * @file Which part of an app record belongs to THIS installation, and which part travels.
 *
 * An app record mixes two things. Its identity and the consent the operator gave — hid, bundle,
 * name, label, endpoints, `installed`, the installation checksum and the installed version — are
 * configuration: committed with the configuration tree and deployed from one environment to the
 * next, which is what the boot reconcile converges on. Where the app actually runs is not: a
 * developer's checkout registers a process on localhost, the live host runs a managed container
 * under an alias with an image and a container id. Committing one overwrites the other. The same
 * rule splits the sidecars: the ones the operator agreed to travel, the containers and the choice
 * of optional sidecars stay on this host. The icon stays here too: it is the hid of an asset in the
 * database of this installation.
 *
 * So the record is persisted as two configurations. `app` carries what travels, `appInstance`
 * carries the fields listed here — filed beside the record as `system/apps/<name>.appInstance.yml`,
 * gitignored and written by the core alone. Apps are a global registry, not bundle content: their
 * CONFIG_TYPES rows name that fixed folder, independent of the app's declared bundle, which often
 * does not exist yet at registration and would otherwise misfile the record under `unknown/`. The
 * configuration layer knows nothing of the pairing beyond where to file it: it stores and loads two
 * documents, and {@link mergeAppRecord} / {@link persistApp} are the only places that put them
 * together or apart.
 *
 * The instance is a BC of its own (config type `appInstance`): its hid is derived from the
 * app's (appOwnedHid) and it names its app, so server code resolves it by hid
 * (`Resolver.resolveServer`). Both keys are written by the next persistApp of the app; an older
 * core ignores them, since the configuration layer files and finds the document by bundle, name
 * and type.
 *
 * Two writes of one app never overlap: {@link persistApp} runs them in the order they were started,
 * so an older record can not land on disk after a newer one.
 */

/** The configuration type this installation's state of an app is stored as. */
export const APP_INSTANCE_TYPE = 'appInstance';

/** The fields of an app record that describe this installation rather than the app. */
export const APP_INSTANCE_FIELDS = [
    'host',
    'port',
    'frontendURI',
    'managed',
    'alias',
    'image',
    'pullSource',
    'configurationPath',
    'publishedPorts',
    'containerId',
    'containerStatus',
    'updateChecksum',
    // The hid of an asset in the database of this installation. Another instance does not have
    // that asset, so the reference must not travel (see `package/ensureAppIcon.ts`).
    'icon',
    // Which optional sidecars run here, and the sidecar containers that run. The consented
    // sidecars themselves travel with the record.
    'sidecarsEnabled',
    'sidecarContainers',
] as const;

export type AppInstanceField = typeof APP_INSTANCE_FIELDS[number];

/** The committed half: an app as `IApp` minus where this installation runs it. */
export type IAppRecord = Omit<IApp, AppInstanceField>;

/**
 * The local half: where this installation runs the app, under the record's identifiers. `_hid` and
 * `app` are absent only for a record without a hid.
 */
export type IAppInstance = Partial<Pick<IApp, AppInstanceField>> & {
    /** Derived from the app's hid (appOwnedHid), never generated nor taken from a stored yml. */
    _hid?: string;
    type: typeof APP_INSTANCE_TYPE;
    bundle: IApp['bundle'];
    name: string;
    /** The hid of the app this installation runs. */
    app?: string;
    deleted?: boolean;
};

const INSTANCE = new Set<string>(APP_INSTANCE_FIELDS);

/** True when the values carry at least one installation-local field. */
export function hasAppInstanceFields(values: IValues): boolean {
    return Object.keys(values).some((key) => INSTANCE.has(key) && values[key] !== undefined);
}

/**
 * The record as it is committed, and the instance document kept beside it. The instance carries
 * the record's identifiers so the configuration layer can file and match it like any other
 * document, and a soft-delete on the record is a soft-delete on both. Its hid, derived from the
 * app's, is its first key and the app's hid follows its identifiers.
 */
export function splitAppRecord(values: IApp): { record: IAppRecord; instance: IAppInstance } {
    const record: IValues = {};
    const appHid = values._hid === undefined ? '' : String(values._hid);
    const instance: IValues = appHid
        ? { _hid: appOwnedHid('AppInstance', appHid), type: APP_INSTANCE_TYPE, bundle: values.bundle, name: values.name, app: appHid }
        : { type: APP_INSTANCE_TYPE, bundle: values.bundle, name: values.name };
    for (const [key, value] of Object.entries(values)) {
        if (value === undefined) {
            continue;
        }
        (INSTANCE.has(key) ? instance : record)[key] = value;
    }
    if (values.deleted === true) {
        instance.deleted = true;
    }
    return { record: record as IAppRecord, instance: instance as IAppInstance };
}

/**
 * The record with this installation's state laid over it. The instance wins over anything a
 * record still carries from before the split, so a pulled record never changes where an app runs.
 *
 * Loosely typed on purpose: what comes off the disk is not yet an `IApp`. A record pulled into
 * an environment that has no instance for it yet has no host and port until the app registers or
 * the core provisions it — which is why AppSchema accepts a record without them.
 */
export function mergeAppRecord(record: IValues, instance: IValues | undefined): IValues {
    if (!instance) {
        return record;
    }
    const merged: IValues = { ...record };
    for (const key of APP_INSTANCE_FIELDS) {
        if (instance[key] !== undefined) {
            merged[key] = instance[key];
        }
    }
    return merged;
}

/**
 * What a stored instance document holds of `_hid` and `app` that is not what its app derives — a yml
 * copied by hand from another app, say — as the messages to log. Never trusted: the instance is
 * matched to its record by name, its hid is derived anew, and the next persistApp of the app
 * writes both keys right.
 */
export function untrustedInstanceKeys(instance: IValues | undefined, appHid: string): Array<string> {
    if (!instance || !appHid) {
        return [];
    }
    const expected: IValues = { _hid: appOwnedHid('AppInstance', appHid), app: appHid };
    return ['_hid', 'app']
        .filter((key) => instance[key] !== undefined && String(instance[key]) !== expected[key])
        .map((key) => `The ${APP_INSTANCE_TYPE} configuration of app "${String(instance.name)}" holds ${key} ${String(instance[key])}, not ${String(expected[key])} — ignored, the next write of the app corrects it`);
}

/** The last write of each app that is still running, by app hid (or name, for a record without one). */
const writesInFlight = new Map<string, Promise<void>>();

/**
 * Persist an app record as its two configurations — the one write path for app records. Each is
 * written through its config type's store (`ConfigTypeRegistry.store`), the same ConfigurationDAO
 * call into the same folder.
 *
 * The writes of one app run one after the other, in the order they were started. Each write
 * takes the values it was called with.
 *
 * Every write is announced as `app:update` under `["app", <hid>]` once both documents are on
 * disk: an install, an update or a registration changes what the app delivers (its version,
 * so the url of its widget bundles, and its endpoints), and a browser holding those with an
 * infinite stale time needs the signal to fetch them anew.
 */
export function persistApp(values: IApp): Promise<void> {
    // Split now, not when the turn of this write comes: the caller's values are what gets written.
    const { record, instance } = splitAppRecord(values);
    const hid = String(values._hid ?? "");
    const key = hid || String(values.name ?? "");
    const write = async (): Promise<void> => {
        const registry = ConfigTypeRegistry.getInstance();
        await registry.store('app').write(record);
        await registry.store(APP_INSTANCE_TYPE).write(instance);
        if (!hid) { return; }
        EventLogService.getInstance().emit({
            source: ["app", hid],
            action: "update",
            name: "app:update",
            payload: { content: hid },
        });
    };
    // Writes of one app run one after the other, in the order they were started. A registration
    // and the end of an install can write at the same time, and the older write must not land last.
    const previous = writesInFlight.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(write);
    const settled = next.catch(() => undefined);
    writesInFlight.set(key, settled);
    void settled.then(() => {
        if (writesInFlight.get(key) === settled) {
            writesInFlight.delete(key);
        }
    });
    return next;
}
