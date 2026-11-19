import type { ConfigChangeKind, IMigrationOperationParams } from 'herp-types';
import { FileConfigStore, type ConfigDocument } from '../../configTypes/ConfigStore.js';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import { removeConfigurationListEntries, type ConfigurationListKind } from '../../configTypes/configurationListMerge.js';
import { consoleLog } from '../../utils/helper.js';
import type { ConfigOperationContext } from './types.js';
import { fieldListsOf } from './fieldDelivery.js';
import { findBundleHid } from './helpers.js';

/**
 * @file `removeConfigurationListEntry`: takes one entry out of a list inside a configuration document — a
 * placement out of a form or display, an action out of a list of menus, a column or row action out
 * of a view, an item out of an enumeration. A delivery only ever adds to these lists
 * (configTypes/configurationListMerge), so this is how an entry leaves one: an app ships it in a migration when
 * it stops delivering the entry. The document is named by its type, name and bundle, the list by
 * its key and the entry by what it is told apart by (the hid it places, an item key).
 *
 * Done when the document, the bundle or the entry is not there, so a retried migration finds
 * nothing left to do. A key that is no list of the type is an authoring mistake and fails.
 */

/** A stored document as the config store finds it. */
type StoredDocument = NonNullable<Awaited<ReturnType<FileConfigStore['find']>>>;

/** The lists of a registered document type, by key. */
function documentListsOf(configType: string): Readonly<Record<string, ConfigurationListKind>> {
    const descriptor = ConfigTypeRegistry.getInstance().get(configType);
    const lists: Record<string, ConfigurationListKind> = {};
    if (descriptor?.persistence.kind === 'migration') {
        for (const rule of descriptor.persistence.keys) {
            if (rule.merge) {
                lists[rule.key] = rule.merge;
            }
        }
    }
    return lists;
}

/** The keys a document of the type is written back by. */
function writeIdentifiersOf(configType: string): Array<string> {
    const descriptor = ConfigTypeRegistry.getInstance().get(configType);
    if (configType !== 'field' && descriptor?.persistence.kind === 'migration') {
        return [...descriptor.persistence.writeIdentifiers];
    }
    return ['_hid', 'type'];
}

/** The document a removal names and the kind of its list; undefined when the document is not there. */
async function targetOf(
    ctx: ConfigOperationContext,
    params: IMigrationOperationParams,
): Promise<{ file: StoredDocument; kind: ConfigurationListKind; list: string } | undefined> {
    const configType = String(params.configType ?? '');
    const list = String(params.list ?? '');
    if (!configType || !list || params.entry === undefined || params.entry === null || !params.name) {
        throw new Error('removeConfigurationListEntry needs configType, name, bundle, list and entry');
    }

    // A field's lists depend on its field type, which only the stored field says.
    if (configType !== 'field') {
        const lists = documentListsOf(configType);
        if (!Object.hasOwn(lists, list)) {
            const known = Object.keys(lists);
            throw new Error(`A ${configType} has no list "${list}"${known.length ? ` — its lists are ${known.join(', ')}` : ' at all'}`);
        }
    }

    let bundleHid: string;
    try {
        bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, String(params.bundle));
    } catch {
        return undefined;
    }
    const file = await new FileConfigStore(ctx).find({ type: configType, name: params.name, bundle: bundleHid });
    if (!file) {
        return undefined;
    }

    const lists = configType === 'field' ? fieldListsOf(String(file.data.fieldType ?? '')) : documentListsOf(configType);
    if (!Object.hasOwn(lists, list)) {
        const known = Object.keys(lists);
        throw new Error(`A ${String(file.data.fieldType ?? '')} field has no list "${list}"${known.length ? ` — its lists are ${known.join(', ')}` : ' at all'}`);
    }
    return { file, kind: lists[list], list };
}

export async function removeConfigurationListEntry(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const target = await targetOf(ctx, params);
    const described = `${String(params.configType)} "${String(params.name)}"`;
    if (!target) {
        consoleLog(`${described} is not there, nothing to remove from its ${String(params.list)}`);
        return;
    }
    const { file, kind, list } = target;
    const { value, removed } = removeConfigurationListEntries(kind, file.data[list], String(params.entry));
    if (removed === 0) {
        consoleLog(`Entry "${String(params.entry)}" already absent from ${list} of ${described}, skipping removal`);
        return;
    }
    const data: ConfigDocument = file.data;
    data[list] = value;
    await new FileConfigStore(ctx).update(file, writeIdentifiersOf(String(params.configType)));
    consoleLog(`Removed entry "${String(params.entry)}" from ${list} of ${described}`);
}

/** `unchanged` when the end state is reached: the document or the entry is not there. */
export async function removeConfigurationListEntryChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    const target = await targetOf(ctx, params);
    if (!target) {
        return 'unchanged';
    }
    return removeConfigurationListEntries(target.kind, target.file.data[target.list], String(params.entry)).removed > 0 ? 'update' : 'unchanged';
}
