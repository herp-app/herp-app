import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import type { ConfigOperationContext, BundleConfig } from './types.js';
import type { ConfigChangeKind, IMigrationOperationParams } from 'herp-types';

/**
 * @file Shared helpers of the config migration writers, the ones several types use: the bundle
 * lookup and the change detection the generic `ensure*` operations share. What only one type
 * needs sits with that type (entities/entityFiles, fields/fieldFiles).
 */


export async function findBundleHid(ctx: ConfigOperationContext, bundleName: string): Promise<string> {
    const bundleFile = await ctx.fileAdapter.findFile<BundleConfig>(
        ctx.configurationsPath,
        { type: 'bundle', name: bundleName },
    );
    if (!bundleFile) {
        throw new Error(`Bundle "${bundleName}" not found`);
    }
    return bundleFile.data._hid;
}


export async function ensureBundleExists(ctx: ConfigOperationContext, bundleName: string, bundleHid?: string): Promise<string> {
    const bundleFile = await ctx.fileAdapter.findFile<BundleConfig>(
        ctx.configurationsPath,
        { type: 'bundle', name: bundleName },
    );

    if (bundleFile) { return bundleFile.data._hid; }

    const hid = bundleHid || generateNewId('Bundle').toString();
    const bundleData: BundleConfig = {
        _hid: hid,
        type: 'bundle',
        name: bundleName,
        label: bundleName,
    };

    const bundleDirPath = Path.join(ctx.configurationsPath, bundleName);
    await Fs.promises.mkdir(bundleDirPath, { recursive: true });

    const filePath = Path.join(bundleDirPath, `${bundleName}.bundle.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(bundleData));
    consoleLog(`Created bundle "${bundleName}"`);

    return hid;
}


/**
 * Shared change detection for generic ensure* operations (form, view, display, etc.).
 *
 * Answers what the operation would *do* rather than merely whether it would do something. The
 * distinction is the whole point of a review: an operator looking at an update wants to see the two
 * or three objects that actually change, and telling "creates" from "rewrites" from "nothing" is
 * what turns a list of everything a package contains into that.
 *
 * The fields listed are the ones the matching `ensureX` writes — they have to stay in step, or this
 * reports "unchanged" for a difference that is then written anyway.
 */
export async function configChangeKind(
    ctx: ConfigOperationContext,
    type: string,
    params: IMigrationOperationParams,
    fields: string[],
): Promise<ConfigChangeKind> {
    let bundleHid: string;
    try {
        bundleHid = type === 'bundle'
            ? ''
            : (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
    } catch {
        return 'create'; // Bundle not found → nothing of this exists yet
    }

    const identifiers = type === 'bundle'
        ? { type, name: params.name }
        : { type, name: params.name, bundle: bundleHid };

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        identifiers,
    );

    if (!existing) { return 'create'; }

    return storedChangeKind(existing.data as Record<string, unknown>, params, fields);
}

/**
 * Whether the params would change a stored document, over the given keys: the comparison of
 * {@link configChangeKind} for a caller that already holds the document, so it is not searched a
 * second time.
 */
export function storedChangeKind(data: Readonly<Record<string, unknown>>, params: IMigrationOperationParams, fields: ReadonlyArray<string>): 'update' | 'unchanged' {
    for (const field of fields) {
        if (params[field] !== undefined && !_.isEqual(data[field], params[field])) {
            // A cleared value and an absent key mean the same thing: the writers delete the yml
            // key when a value is cleared, so this pairing reported as "update" would produce a
            // fresh no-op migration on every single save, forever.
            if (data[field] === undefined && isClearedValue(params[field])) {
                continue;
            }
            return 'update';
        }
    }

    return 'unchanged';
}

/** Empty in every shape a designer payload clears to — the values whose yml key a writer deletes. */
function isClearedValue(value: unknown): boolean {
    return value === null
        || value === ''
        || (Array.isArray(value) && value.length === 0)
        || (_.isPlainObject(value) && Object.keys(value as object).length === 0);
}
