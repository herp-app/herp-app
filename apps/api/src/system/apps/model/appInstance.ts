import type { IValues } from '../../fields/BaseCollection.js';
import type { IApp } from './App.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import EventLogService from '../../eventLogs/EventLogService.js';

/**
 * @file Which part of an app record belongs to THIS installation, and which part travels.
 *
 * An app record mixes two things. Its identity and the consent the operator gave — hid, bundle,
 * name, label, endpoints, `installed`, the installation checksum and the installed version — are
 * configuration: committed with the configuration tree and deployed from one environment to the
 * next, which is what the boot reconcile converges on. Where the app actually runs is not: a
 * developer's checkout registers a process on localhost, the live host runs a managed container
 * under an alias with an image and a container id. Committing one overwrites the other.
 *
 * So the record is persisted as two configurations. `app` carries what travels, `appInstance`
 * carries the fields listed here — filed beside the record as `system/apps/<name>.appInstance.yml`,
 * gitignored and written by the core alone. The configuration layer knows nothing of the
 * pairing beyond where to file it: it stores and loads two documents, and
 * {@link mergeAppRecord} / {@link persistApp} are the only places that put them together or apart.
 */

/** The configuration type this installation's state of an app is stored as. */
export const APP_INSTANCE_TYPE = 'appInstance';

/**
 * Where both documents are filed. Apps are a global registry, not bundle content: the folder is
 * fixed and independent of the app's declared bundle, which often does not exist yet at
 * registration and would otherwise misfile the record under `unknown/`.
 */
export const APP_CONFIGURATION_DIRECTORY = 'system/apps';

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
] as const;

export type AppInstanceField = typeof APP_INSTANCE_FIELDS[number];

/** The committed half: an app as `IApp` minus where this installation runs it. */
export type IAppRecord = Omit<IApp, AppInstanceField>;

/** The local half: where this installation runs the app, under the record's identifiers. */
export type IAppInstance = Partial<Pick<IApp, AppInstanceField>> & {
    type: typeof APP_INSTANCE_TYPE;
    bundle: IApp['bundle'];
    name: string;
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
 * document, and a soft-delete on the record is a soft-delete on both.
 */
export function splitAppRecord(values: IApp): { record: IAppRecord; instance: IAppInstance } {
    const record: IValues = {};
    const instance: IValues = { type: APP_INSTANCE_TYPE, bundle: values.bundle, name: values.name };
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
 * Persist an app record as its two configurations — the one write path for app records.
 *
 * Every write is announced as `app:update` under `["app", <hid>]` once both documents are on
 * disk: an install, an update or a registration changes what the app delivers (its version,
 * so the url of its widget bundles, and its endpoints), and a browser holding those with an
 * infinite stale time needs the signal to fetch them anew.
 */
export async function persistApp(values: IApp): Promise<void> {
    const { record, instance } = splitAppRecord(values);
    const dao = ConfigurationDAO.getInstance();
    await dao.set(record, { directory: APP_CONFIGURATION_DIRECTORY });
    await dao.set(instance, { directory: APP_CONFIGURATION_DIRECTORY });
    const hid = String(values._hid ?? "");
    if (!hid) return;
    EventLogService.getInstance().emit({
        source: ["app", hid],
        action: "update",
        name: "app:update",
        payload: { content: hid },
    });
}
