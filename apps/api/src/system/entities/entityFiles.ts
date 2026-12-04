import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import { generateNewId } from '../utils/idProvider/IdProvider.js';
import { consoleLog } from '../utils/helper.js';
import { pluralizeType } from '../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext, EntityConfig, EntityFile } from '../migrations/configOperations/types.js';
import { featureFolderOf } from '../migrations/configOperations/helpers.js';

/**
 * @file The entity ymls as files: find the yml of an entity, create it and write it back. Used by
 * the writers of the entity and by the field writers, which dock fields into an entity. A new
 * entity of a feature is filed under the folder of that feature and names it in `feature`.
 */


export async function findEntity(ctx: ConfigOperationContext, entityName: string, bundleHid: string): Promise<EntityFile | null> {
    return ctx.fileAdapter.findFile<EntityConfig>(
        ctx.configurationsPath,
        { type: 'entity', name: entityName, bundle: bundleHid },
    );
}


/** The entity a create writes. */
export interface INewEntity {
    name: string;
    /** The bundle of the entity: the name of its folder, and its hid. */
    bundleName: string;
    bundleHid: string;
    label: string;
    description?: string;
    /** The hid of the entity. Without one a new hid is made. */
    hid?: string;
    /** The hid of the feature the entity belongs to. None for an entity of the core. */
    feature?: string;
    /** The entity's remaining configuration keys, already filtered by the caller. */
    values?: Record<string, unknown>;
}

/**
 * Write the yml of a new entity: `<bundle>/entities/<name>.entity.yml`, and for an entity of a
 * feature `<bundle>/features/<feature name>/entities/<name>.entity.yml` with the key `feature`
 * right after `bundle`. The folder of the feature is looked up before anything is written, so a
 * feature that cannot take the entity refuses the create (helpers.featureFolderOf).
 */
export async function createEntityFile(ctx: ConfigOperationContext, entity: INewEntity): Promise<void> {
    const { name, bundleName, bundleHid, label, description, feature } = entity;
    const featureFolder = await featureFolderOf(ctx, feature, bundleHid);

    const entityData: EntityConfig = {
        _hid: entity.hid || generateNewId('Entity').toString(),
        type: 'entity',
        bundle: bundleHid,
        ...(feature ? { feature } : {}),
        name,
        label,
        fields: {},
    };
    if (description) { entityData.description = description; }
    for (const [key, value] of Object.entries(entity.values ?? {})) {
        entityData[key] = value;
    }

    const dirPath = Path.join(ctx.configurationsPath, bundleName, featureFolder, pluralizeType('entity'));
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
