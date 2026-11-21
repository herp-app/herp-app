import * as Path from 'path';
import _ from 'lodash';
import type { ConfigChangeKind, IMigrationOperationParams } from 'herp-types';
import { generateNewId } from '../utils/idProvider/IdProvider.js';
import { consoleLog } from '../utils/helper.js';
import type { ConfigOperationContext } from '../migrations/configOperations/types.js';
import { configChangeKind, findBundleHid, storedChangeKind } from '../migrations/configOperations/helpers.js';
import type { IConfigTypeDescriptor, IMigrationPersistence } from './defineConfigType.js';
import { EMPTINESS, clearedShapeOf, deliveredParams, deliveryModeOf, keyUpdateOf, missingDockTarget, writesOnCreate } from './keyRules.js';
import { FileConfigStore, type ConfigDocument } from './ConfigStore.js';

/**
 * @file The generic `ensure<Type>` / `remove<Type>` / change detection of every registered migration
 * type, driven by its descriptor's key rules. They write the same bytes the old per-type writers
 * wrote, and the goldens of `characterization` pin these bytes. The bundle hid is delivered or looked up by
 * name. The document is found by a recursive scan that also matches soft-deleted ones. An update
 * changes the stored document in place. It keeps the key order, appends a new key in rule order and
 * writes the document back by the write identifiers. A create writes a fresh file in the order
 * `_hid, type, bundle, name, label`, then the create defaults, then the keys. An operation of a
 * delivery (`delivery` param) merges the list keys instead of writing them, and as a dock writes
 * nothing but those and never creates the document (keyRules.deliveredParams).
 */

function migrationPersistenceOf(descriptor: IConfigTypeDescriptor): IMigrationPersistence {
    if (descriptor.persistence.kind !== 'migration') {
        throw new Error(`Config type "${descriptor.type}" is not written through migrations`);
    }
    return descriptor.persistence;
}

/** The delivered bundle hid, else the hid of the bundle named in the params (throws when unknown). */
async function bundleHidOf(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<string> {
    return (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
}

/** The keys a document of the type is found by. */
function identityOf(descriptor: IConfigTypeDescriptor, persistence: IMigrationPersistence, params: IMigrationOperationParams, bundleHid: string): Record<string, unknown> {
    const identity: Record<string, unknown> = { type: descriptor.type };
    for (const key of persistence.identity) {
        identity[key] = params[key];
    }
    identity.bundle = bundleHid;
    return identity;
}

/** Folder of a created document below its bundle's folder: the row's bundle folder. */
function folderOf(descriptor: IConfigTypeDescriptor): string {
    return 'bundle' in descriptor.info.folder ? descriptor.info.folder.bundle : '';
}

/** The folder a create makes, relative to the configuration root: `<bundle>/<row folder>`. */
function createdDirectory(descriptor: IConfigTypeDescriptor, params: IMigrationOperationParams): string {
    return Path.join(params.bundle as string, folderOf(descriptor));
}

/**
 * The file a create writes, relative to the configuration root: `<bundle>/<row folder>/<file name>.yml`
 * (default file name `<name>.<type>`) — also what a message names when it asks for such a document.
 */
export function createdFilePath(descriptor: IConfigTypeDescriptor, params: IMigrationOperationParams): string {
    const persistence = migrationPersistenceOf(descriptor);
    const fileName = persistence.fileName?.(params) ?? `${params.name}.${descriptor.type}`;
    return Path.join(createdDirectory(descriptor, params), `${fileName}.yml`);
}


/** Write the document the params describe: update it in place when it exists, else create it. */
export async function ensureConfig(ctx: ConfigOperationContext, descriptor: IConfigTypeDescriptor, params: IMigrationOperationParams): Promise<void> {
    const persistence = migrationPersistenceOf(descriptor);
    if (persistence.hooks?.ensure) {
        return persistence.hooks.ensure(ctx, params);
    }
    const { name, bundle, label } = params;
    const bundleHid = await bundleHidOf(ctx, params);
    const store = new FileConfigStore(ctx);

    const delivery = deliveryModeOf(params);
    const existing = await store.find(identityOf(descriptor, persistence, params, bundleHid));
    if (existing) {
        const data = existing.data;
        const sent = delivery ? deliveredParams(persistence.keys, data, params, delivery) : params;
        if (sent.label !== undefined) { data.label = sent.label; }
        for (const rule of persistence.keys) {
            const update = keyUpdateOf(rule, sent);
            if (update === 'write') {
                data[rule.key] = sent[rule.key];
            } else if (update === 'delete') {
                delete data[rule.key];
            }
        }
        await store.update(existing, persistence.writeIdentifiers);
        consoleLog(`Updated ${descriptor.noun} "${name}"`);
        return;
    }
    if (delivery === 'dock') {
        throw new Error(missingDockTarget(descriptor.nounCapitalized, String(name), String(bundle)));
    }

    const data: ConfigDocument = {
        _hid: (params._hid as string) || generateNewId(descriptor.prefix).toString(),
        type: descriptor.type,
        bundle: bundleHid,
        name: name as string,
        label: (label || name) as string,
    };
    for (const rule of persistence.keys) {
        if (rule.createDefault) {
            data[rule.key] = params[rule.key] ?? rule.createDefault();
        }
    }
    const order = persistence.createOrder ?? persistence.keys.map((rule) => rule.key);
    for (const key of order) {
        const rule = persistence.keys.find((candidate) => candidate.key === key);
        if (rule && !rule.createDefault && writesOnCreate(rule, params[key])) {
            data[key] = params[key];
        }
    }
    await store.create(createdDirectory(descriptor, params), createdFilePath(descriptor, params), data);
    consoleLog(`Created ${descriptor.noun} "${name}" in bundle "${bundle}"`);
}


/** Remove the document: soft (`deleted: true`) or by unlinking its file; throws when it is missing. */
export async function removeConfig(ctx: ConfigOperationContext, descriptor: IConfigTypeDescriptor, params: IMigrationOperationParams): Promise<void> {
    const persistence = migrationPersistenceOf(descriptor);
    if (persistence.hooks?.remove) {
        return persistence.hooks.remove(ctx, params);
    }
    const { name } = params;
    const bundleHid = await bundleHidOf(ctx, params);
    const store = new FileConfigStore(ctx);

    const file = await store.find(identityOf(descriptor, persistence, params, bundleHid));
    if (!file) {
        throw new Error(`${descriptor.nounCapitalized} "${name}" not found`);
    }

    if (persistence.remove === 'unlink') {
        await store.unlink(file);
        consoleLog(`Removed ${descriptor.noun} "${name}"`);
        return;
    }
    file.data.deleted = true;
    await store.update(file, persistence.writeIdentifiers);
    consoleLog(`Deleted ${descriptor.noun} "${name}"`);
}


/**
 * What `ensureConfig` would do with the params. `'keys'` is the shared `configChangeKind`. It can
 * answer 'update' where ensure would change nothing. This matches the old per-type writers, and the
 * goldens pin it.
 * `'clearAware'` treats a cleared param like an absent key.
 */
export async function changeKindOf(ctx: ConfigOperationContext, descriptor: IConfigTypeDescriptor, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    const persistence = migrationPersistenceOf(descriptor);
    if (persistence.hooks?.changeKind) {
        return persistence.hooks.changeKind(ctx, params);
    }
    const compared = persistence.changeKindKeys ?? ['label', ...persistence.keys.map((rule) => rule.key)];
    const delivery = deliveryModeOf(params);
    if (persistence.changeKind === 'keys' && !delivery) {
        return configChangeKind(ctx, descriptor.type, params, [...compared]);
    }

    let bundleHid: string;
    try {
        bundleHid = await bundleHidOf(ctx, params);
    } catch {
        return 'create'; // Bundle not found → neither is the document
    }
    const existing = await new FileConfigStore(ctx).find(identityOf(descriptor, persistence, params, bundleHid));
    if (!existing) { return 'create'; }

    // A delivery is compared by what it would write: the lists with its entries merged in, and
    // for a dock nothing else. A missing dock target counts as work above, so the ensure runs and
    // its error says what is missing.
    if (delivery) {
        params = deliveredParams(persistence.keys, existing.data, params, delivery);
    }
    if (persistence.changeKind === 'keys') {
        // The document is in hand: compared here, not searched for a second time.
        return storedChangeKind(existing.data, params, compared);
    }

    const data = existing.data;
    for (const key of compared) {
        if (params[key] === undefined) { continue; }
        const rule = persistence.keys.find((candidate) => candidate.key === key);
        const cleared = rule ? clearedShapeOf(rule) : undefined;
        if (cleared && EMPTINESS[cleared](params[key])) {
            if (data[key] !== undefined) { return 'update'; } // ensure would delete the key
        } else if (!_.isEqual(data[key], params[key])) {
            return 'update';
        }
    }
    return 'unchanged';
}
