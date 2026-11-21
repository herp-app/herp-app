import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import { generateNewId } from '../utils/idProvider/IdProvider.js';
import { consoleLog } from '../utils/helper.js';
import { pluralizeType } from '../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext, EntityConfig, EntityFile } from '../migrations/configOperations/types.js';

/**
 * @file The entity ymls as files: find the yml of an entity, create it and write it back. Used by
 * the writers of the entity and by the field writers, which dock fields into an entity.
 */


export async function findEntity(ctx: ConfigOperationContext, entityName: string, bundleHid: string): Promise<EntityFile | null> {
    return ctx.fileAdapter.findFile<EntityConfig>(
        ctx.configurationsPath,
        { type: 'entity', name: entityName, bundle: bundleHid },
    );
}


export async function createEntityFile(
    ctx: ConfigOperationContext,
    name: string,
    bundleName: string,
    bundleHid: string,
    label: string,
    description?: string,
    entityHid?: string,
    /** The entity's remaining configuration keys, already filtered by the caller. */
    extraValues?: Record<string, unknown>,
): Promise<void> {
    const hid = entityHid || generateNewId('Entity').toString();
    const entityData: EntityConfig = {
        _hid: hid,
        type: 'entity',
        bundle: bundleHid,
        name,
        label,
        fields: {},
    };
    if (description) { entityData.description = description; }
    for (const [key, value] of Object.entries(extraValues ?? {})) {
        entityData[key] = value;
    }

    const dirPath = Path.join(ctx.configurationsPath, bundleName, pluralizeType('entity'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.entity.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(entityData));
    consoleLog(`Created entity "${name}" in bundle "${bundleName}"`);
}


export async function writeEntityBack(ctx: ConfigOperationContext, entityFile: EntityFile): Promise<void> {
    await ctx.fileAdapter.writeFile(
        entityFile.data,
        entityFile.path,
        entityFile.filename,
        entityFile.fileFormat,
        ['bundle', 'name', 'type'],
    );
}
