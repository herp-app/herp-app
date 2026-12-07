import * as Path from 'path';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { isConfigName } from './configNameRule.js';
import { createdFilePath } from './configTypeOperations.js';
import { featuresFolder } from '../migrations/configOperations/helpers.js';
import { FEATURE_TYPE } from 'herp-types';

/**
 * @file The rules of a globally named config type (`nameScope: 'global'`, today the counter): its
 * consumer addresses a document by name alone, so a name stands for one document across all
 * bundles, and a definition may not take over the state a name already holds without one. Checked
 * against configurations another party delivers, before they are written (validateAppConfigurations
 * for an app); which types follow these rules is the registry's answer, never a list here.
 * The file a refusal tells the administrator to add is the one a writer would create. For a
 * document of a feature it lies below the folder of that feature.
 */

/** A raw configuration as delivered — the shape of its yml: a type, and for a named type a name. */
export interface IDeliveredConfiguration {
    [key: string]: unknown;
    type: string;
    name?: string;
}

/** How a named configuration is called in a message. */
function describe(type: string, name: string): string {
    return `${type} "${name}"`;
}

/** The name of a bundle hid, from the delivered or the installed bundle documents; else the hid. */
function bundleNameOf(bundleHid: string, configurations: ReadonlyArray<IDeliveredConfiguration>, installed: ReadonlyArray<Record<string, unknown>>): string {
    const bundle = [...configurations, ...installed].find((document) => document.type === 'bundle' && String(document._hid) === bundleHid);
    return typeof bundle?.name === 'string' ? bundle.name : bundleHid;
}

/**
 * The folder a writer files a new document of the delivered configuration under, below the folder
 * of its bundle: `features/<name>` when its key `feature` names a feature of its bundle, delivered
 * or installed. Else it is "", the bundle folder itself. That is the case for a document of the
 * core, and for a key the feature check of the delivery refuses: no writer would create that file.
 */
function featureFolderOfDelivered(configuration: IDeliveredConfiguration, configurations: ReadonlyArray<IDeliveredConfiguration>, installed: ReadonlyArray<Record<string, unknown>>): string {
    const { feature, bundle } = configuration;
    if (typeof feature !== 'string' || feature === '') {
        return '';
    }
    const named = [...configurations, ...installed].find((document) => document.type === FEATURE_TYPE && document._hid === feature && String(document.bundle) === String(bundle));
    return named && isConfigName(named.name) ? Path.join(featuresFolder(), String(named.name)) : '';
}

/**
 * Names of a globally named type that the delivery defines twice or that another bundle of this
 * instance already defines. Applied, the delivered document would be filed beside the other one
 * under its own bundle and silently share the other's state or lose against it (a counter's draws
 * live by name, and CounterService uses the first definition of a name), so it is refused and the
 * operator or the deliverer renames one of them. The delivering bundle's own document of that name
 * is the one a write updates, never a clash.
 */
export function globalNameClashes(configurations: ReadonlyArray<IDeliveredConfiguration>, installed: ReadonlyArray<Record<string, unknown>>): Array<string> {
    const registry = ConfigTypeRegistry.getInstance();
    const clashes: Array<string> = [];
    const delivered = new Set<string>();
    for (const configuration of configurations) {
        const { type, name } = configuration;
        if (!registry.isNamedGlobally(type) || typeof name !== 'string') {
            continue;
        }
        const key = `${type}.${name}`;
        if (delivered.has(key)) {
            clashes.push(`${describe(type, name)} is delivered more than once — ${type} names are global`);
        }
        delivered.add(key);
        const other = installed.find((existing) => existing.type === type && existing.name === name && String(existing.bundle) !== String(configuration.bundle));
        if (other) {
            clashes.push(`${describe(type, name)} is already defined by bundle ${String(other.bundle)} (${String(other._hid)}) — ${type} names are global`);
        }
    }
    return clashes;
}

/**
 * Names of a globally named type that already hold state in this installation while no live
 * document of the type defines them — a counter holds state from its first draw on, without any yml
 * definition, which is the common case. Applied, the delivered definition would silently take that
 * state over: a counter would share the operator's numbering (invoice numbers, say) and have the
 * deliverer's period, start and kind imposed on it. A name the delivering bundle defines is its own
 * (an update), a name another bundle defines is globalNameClashes' finding, a name without state is
 * new — all accepted here. The state comes from the type's runtime (`namesInUse`, across every
 * tenant), asked once per type and only when the delivery holds a name of such a type that no live
 * document defines; a state that cannot be read fails the check, it never lets a name through.
 * Names compare exactly, as the runtime keys its state (CounterService a counter's state and its
 * definition): another letter case or surrounding whitespace is another name.
 *
 * Accepted drawback: a bundle that holds state under a name before it ships the definition is
 * refused on its next delivery until an administrator adds the definition to the bundle in this
 * installation.
 */
export async function stateOnlyNameClashes(configurations: ReadonlyArray<IDeliveredConfiguration>, installed: ReadonlyArray<Record<string, unknown>>): Promise<Array<string>> {
    const registry = ConfigTypeRegistry.getInstance();
    const notDefined = new Map<string, Map<string, IDeliveredConfiguration>>();
    for (const configuration of configurations) {
        const { type, name } = configuration;
        if (!registry.isNamedGlobally(type) || typeof name !== 'string') {
            continue;
        }
        // A soft-deleted definition defines nothing: the delivery would revive it over the state.
        if (installed.some((existing) => existing.type === type && existing.name === name && existing.deleted !== true)) {
            continue;
        }
        const byName = notDefined.get(type) ?? new Map<string, IDeliveredConfiguration>();
        if (!byName.has(name)) {
            byName.set(name, configuration);
        }
        notDefined.set(type, byName);
    }

    const clashes: Array<string> = [];
    for (const [type, byName] of notDefined) {
        const inUse = await registry.namesInUse(type);
        const descriptor = registry.get(type);
        if (!inUse || !descriptor) {
            // A globally named type is registered and its runtime answers, else the registry threw.
            throw new Error(`globalNames: the state of the globally named type "${type}" cannot be checked`);
        }
        for (const [name, configuration] of byName) {
            if (!inUse.has(name)) {
                continue;
            }
            const bundleHid = String(configuration.bundle);
            const bundleName = bundleNameOf(bundleHid, configurations, installed);
            const file = createdFilePath(descriptor, { name, bundle: bundleName }, featureFolderOfDelivered(configuration, configurations, installed));
            clashes.push(`${describe(type, name)} already holds state in this installation and bundle ${bundleName} (${bundleHid}) does not define it — `
                + `if it belongs to this app, add ${file} to this installation's configuration and reload it; otherwise rename the app's ${type}`);
        }
    }
    return clashes;
}
