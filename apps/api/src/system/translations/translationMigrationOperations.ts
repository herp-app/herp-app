import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import type { IMigrationOperationParams, ITranslationStrings, ConfigChangeKind } from 'herp-types';
import { generateNewId } from '../utils/idProvider/IdProvider.js';
import { consoleLog } from '../utils/helper.js';
import type { ConfigOperationContext } from '../migrations/configOperations/types.js';
import { findBundleHid } from '../migrations/configOperations/helpers.js';

/**
 * @file The translation migration operations on the translation ymls: ensureTranslation,
 * removeTranslation and their change detector. A translation file is found by bundle and language.
 * It is one document per bundle and language, for the core of the bundle and all its features. So
 * these writers neither write nor compare the key `feature`, whatever an operation sends: a
 * `feature` param is not read, and a key set by hand in the yml stays as it is, because an update
 * writes the stored document back. If a writer set the key, the core and each feature would flip
 * it on every delivery (featureKey.writers.spec.ts pins this).
 */


/**
 * Translations are identified by bundle + language — unlike every other config type they carry no
 * `name`, and TranslationService merges all files of a language across bundles at load time. That
 * is why the generic `configChangeKind` helper cannot be reused here.
 */
async function findTranslation(ctx: ConfigOperationContext, bundleHid: string, language: unknown) {
    return ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'translation', bundle: bundleHid, language },
    );
}


function stringsOf(source: Record<string, unknown> | undefined): ITranslationStrings {
    return (source ?? {}) as ITranslationStrings;
}


export async function translationChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    let bundleHid: string;
    try {
        bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
    } catch {
        return 'create'; // Bundle not found → neither is the translation
    }

    const existing = await findTranslation(ctx, bundleHid, params.language);
    if (!existing) { return 'create'; }

    const shipped = stringsOf(params.strings);
    const current = stringsOf((existing.data as Record<string, unknown>).strings as Record<string, unknown>);

    // Only the shipped keys are ours to compare — strings the operator added on top are not a change.
    return Object.entries(shipped).some(([key, value]) => current[key] !== value) ? 'update' : 'unchanged';
}


/**
 * Merge a bundle's translation strings into its translation file, creating it when missing.
 *
 * Deviates deliberately from the other ensure writers: for the keys it ships the app wins and
 * overwrites, because otherwise a corrected wording could never be delivered — a translation is
 * content the app owns, not a layout the operator designs. Keys the operator added on their own
 * are untouched, and removing a key from the app does not remove it here (that is
 * {@link removeTranslation}'s job). There is no merge order per file yet, so an operator has no
 * reliable way to override shipped strings.
 */
export async function ensureTranslation(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { bundle, language } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);
    const shipped = stringsOf(params.strings);

    const existing = await findTranslation(ctx, bundleHid, language);

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        data.strings = { ...stringsOf(data.strings as Record<string, unknown>), ...shipped };
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['language', 'type'],
        );
        consoleLog(`Updated translation "${language}" in bundle "${bundle}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('Translation').toString();
    const translationData: Record<string, unknown> = {
        _hid: hid,
        type: 'translation',
        bundle: bundleHid,
        language,
        strings: shipped,
    };

    // Bundled translations live at the bundle root as translation.<bundle>.<language>.yml — the
    // convention every existing file follows, and there is no pluralized type folder for them.
    const dirPath = Path.join(ctx.configurationsPath, bundle as string);
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `translation.${bundle}.${language}.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(translationData));
    consoleLog(`Created translation "${language}" in bundle "${bundle}"`);
}


/**
 * Drop the shipped keys from a bundle's translation file.
 *
 * Removes keys rather than soft-deleting the file: the file is shared with whatever the operator
 * added, so marking the whole thing `deleted` would silently take their strings with it. Once no
 * string is left the file is soft-deleted the usual way, which ConfigurationDAO skips at load.
 */
export async function removeTranslation(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { bundle, language } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await findTranslation(ctx, bundleHid, language);
    if (!existing) {
        throw new Error(`Translation "${language}" not found in bundle "${bundle}"`);
    }

    const data = existing.data as Record<string, unknown>;
    const remaining = { ...stringsOf(data.strings as Record<string, unknown>) };
    for (const key of Object.keys(stringsOf(params.strings))) {
        delete remaining[key];
    }

    data.strings = remaining;
    if (Object.keys(remaining).length === 0) {
        data.deleted = true;
    }

    await ctx.fileAdapter.writeFile(
        data,
        existing.path,
        existing.filename,
        existing.fileFormat,
        ['language', 'type'],
    );
    consoleLog(`Removed shipped strings from translation "${language}" in bundle "${bundle}"`);
}
