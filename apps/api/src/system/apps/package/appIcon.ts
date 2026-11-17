import type { IAppIcon } from 'herp-types';
import type Content from '../../content/Content.js';
import { Readable } from 'node:stream';
import AssetService from '../../assets/AssetService.js';
import AssetTypeService from '../../assetTypes/AssetTypeService.js';
import ThumbnailService from '../../assets/ThumbnailService.js';
import ContentService from '../../content/ContentService.js';
import UserService from '../../user/UserService.js';
import MongoAdapter from '../../../adapters/MongoAdapter.js';
import HerpId from '../../utils/idProvider/IdProvider.js';
import Resolver from '../../resolver/Resolver.js';
import { IMAGE_ASSET_TYPE } from '../../assetTypes/AssetTypeSystemConfigurations.js';
import AppError from '../AppError.js';

/**
 * @file An app's face: the icon it delivers, stored as an asset and shown wherever the app appears.
 *
 * Nothing here knows about installations or containers — it takes bytes and a user, and answers
 * with the asset hid the app record points at. Install, update and uninstall all reach it by the
 * same three calls, which is why it is one file rather than three copies of the same asset dance.
 * Its writes go through ContentService, past the content events that invalidate the Resolver
 * cache, so each one drops the record it changed from that cache itself.
 *
 * The icon on an app record is the hid of an asset in the database of this instance. A record that
 * came from another instance can name an asset that is not here. So a reference is only trusted
 * when its asset is found ({@link findIconAsset}), and the avatar of the app user is the second
 * place the icon of this instance is known from ({@link iconAssetToReuse}).
 */

/**
 * The asset behind an icon reference, or nothing when the asset is not on this instance or is
 * deleted. A deleted record is still returned by a read by id, so it is checked here.
 */
export async function findIconAsset(iconAssetHid: string | undefined): Promise<Content | undefined> {
    if (!iconAssetHid) {
        return undefined;
    }
    const asset = await ContentService.getInstance().getByHerpId(new HerpId(iconAssetHid)).catch(() => undefined);
    return asset && asset.values.deleted !== true ? asset : undefined;
}

/**
 * The asset a new icon should be stored over, so no second asset is made. First the one on the
 * record, when it is on this instance. Else the avatar of the app user, but only when the user
 * itself created that asset: then it is the icon an earlier install or update stored here. An
 * avatar is a normal field an admin can point at any asset of the library, and such an asset is
 * not the app's to overwrite.
 */
export async function iconAssetToReuse(
    recordedHid: string | undefined,
    appUserHid: string,
    avatarHid: string | undefined,
): Promise<string | undefined> {
    if (await findIconAsset(recordedHid)) {
        return recordedHid;
    }
    const avatar = await findIconAsset(avatarHid);
    return avatar && String(avatar.values.createdBy ?? '') === appUserHid ? avatarHid : undefined;
}

/**
 * Store a delivered icon as an Image asset, reusing the record the app already has.
 *
 * The blob store is content-addressed, so identical bytes always land on the same key — and a
 * recorded asset already carrying that key IS this icon, whatever the update delivered it as.
 * New bytes replace the blob ON that record instead of minting a second one: the hid stays
 * stable, so the app record and the user avatar keep pointing at the current face — and
 * nothing orphans, because asset records have no garbage collection to fall to.
 */
export async function storeAppIcon(icon: IAppIcon, creatorId: string, existingIconHid?: string): Promise<string> {
    const assetType = AssetTypeService.getInstance().getAssetTypeById(IMAGE_ASSET_TYPE);
    if (!assetType) {
        throw new AppError('badData', 'The system Image asset type is not available — the icon cannot be stored.');
    }

    const blob = await AssetService.getInstance().storeBlob(
        assetType,
        icon.filename,
        icon.mimeType,
        Readable.from(Buffer.from(icon.content, 'base64')),
    );

    const schema = ContentService.getInstance().getContentSchemaByName("Bundle.60225c7f7b6d3248e45a5f00", "assets");

    if (existingIconHid) {
        // A reference whose asset is not here or is deleted is simply gone: a fresh asset takes
        // its place.
        const existing = await findIconAsset(existingIconHid);
        if (existing) {
            if ((existing.values.blob as { key?: string } | undefined)?.key === blob.key
                && String(existing.values.filename ?? '') === icon.filename) {
                return existingIconHid;
            }
            await ContentService.getInstance().update(existingIconHid, schema.build({
                ...existing.values,
                filename: icon.filename,
                blob,
                updatedBy: creatorId,
                updatedAt: new Date(),
            }, existing.values));
            Resolver.invalidate(existingIconHid);
            // The cached preview is keyed by the hid this replace deliberately keeps — without
            // this, every viewer keeps meeting the old face.
            await ThumbnailService.getInstance().remove(existingIconHid).catch(() => undefined);
            return existingIconHid;
        }
    }

    // Assets are tenant-scoped, and an app belongs to the instance: its icon lands in the
    // default tenant — the oldest one, the same resolution the request layer applies when a
    // request names none.
    const tenantSchema = ContentService.getInstance().getContentSchemaByName('system', 'tenants');
    const tenants = await MongoAdapter.getInstance().findDocuments('system__tenants', tenantSchema, { sort: { createdAt: 1 }, limit: 1 });
    const tenant = tenants?.[0]?._hid?.toString();

    const asset = await ContentService.getInstance().create(schema.build({
        assetType: IMAGE_ASSET_TYPE,
        filename: icon.filename,
        blob,
        ...(tenant ? { tenant } : {}),
        createdBy: creatorId,
        updatedBy: creatorId,
        createdAt: new Date(),
        updatedAt: new Date(),
    }));
    return asset._hid.toString();
}


/**
 * Dispose of an icon asset the app stops referencing: the record and its cached
 * thumbnail — nothing else would ever collect either. A failing record delete propagates so
 * the caller can keep the reference for a retry; the thumbnail is best-effort.
 */
export async function discardIconAsset(iconAssetHid: string): Promise<void> {
    await ContentService.getInstance().deleteByNameAndId('system', 'assets', iconAssetHid);
    Resolver.invalidate(iconAssetHid);
    await ThumbnailService.getInstance().remove(iconAssetHid).catch(() => undefined);
}


/**
 * Point the app user's avatar at the icon asset — or away from a removed one.
 *
 * The user is the app's face wherever people meet it (comments, createdBy chips, audit
 * trails), and it has to show what the apps list shows. Only a real change is written.
 */
export async function syncAppUserAvatar(appUserEmail: string, iconAssetHid: string | undefined): Promise<void> {
    const user = await UserService.getInstance().getUserByEmail(appUserEmail);
    if ((String(user.values.avatar ?? '') || undefined) === iconAssetHid) {
        return;
    }
    const schema = ContentService.getInstance().getContentSchemaByName('system', 'users');
    await ContentService.getInstance().update(user._hid.toString(), schema.build({
        ...user.values,
        // null, not undefined: undefined means "unchanged" to an update build — null resets.
        avatar: iconAssetHid ?? null,
        updatedAt: new Date(),
    }, user.values));
    Resolver.invalidate(user._hid.toString());
}

/**
 * Removes the icon an app no longer has: the asset is discarded first, then the avatar of the app
 * user is cleared. An asset that is not on this instance, or is deleted already, counts as gone.
 * It throws when one of the two steps fails, so the caller can keep the reference on the record
 * and try again later.
 */
export async function removeRecordedIcon(appUserEmail: string, iconAssetHid: string): Promise<void> {
    if (await findIconAsset(iconAssetHid)) {
        await discardIconAsset(iconAssetHid);
    }
    await syncAppUserAvatar(appUserEmail, undefined);
}
