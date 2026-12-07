import { jest } from '@jest/globals';
import type { IAppIcon, IAssetBlob } from 'herp-types';
import type AssetType from '../../assetTypes/AssetType.js';
import type Content from '../../content/Content.js';
import type ContentSchema from '../../content/ContentSchema.js';
import TestSetup from '../../../../test/TestSetup.js';
import ContentGenerator from '../../../../test/ContentGenerator.js';
import AssetService from '../../assets/AssetService.js';
import AssetTypeService from '../../assetTypes/AssetTypeService.js';
import ThumbnailService from '../../assets/ThumbnailService.js';
import ContentService from '../../content/ContentService.js';
import UserService from '../../user/UserService.js';
import Resolver from '../../resolver/Resolver.js';
import MongoAdapter from '../../../adapters/MongoAdapter.js';
import TenantService from '../../tenants/TenantService.js';
import { discardIconAsset, findIconAsset, iconAssetToReuse, removeRecordedIcon, storeAppIcon, syncAppUserAvatar } from './appIcon.js';

/**
 * @file Unit tests of the app icon helpers: replacing, discarding and pointing the app user's
 * avatar at an icon asset each drop the record the Resolver may have cached — these writes go past
 * the content events that would invalidate it. A reference counts only when its asset is on this
 * instance and not deleted, and removing an icon whose asset is gone still clears the avatar.
 */

describe('app icon', () => {

    const test = new TestSetup();

    beforeAll(async () => { await test.beforeAll(); });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); TenantService.getInstance().reset(); });
    afterEach(async () => { await test.afterEach(); jest.restoreAllMocks(); });

    const ICON_HID = 'Content__system__assets.5e46457051e6aab371ec8888';
    const CREATOR = 'Content__system__users.5e46457051e6aab371ec9999';
    const ICON: IAppIcon = { filename: 'icon.png', mimeType: 'image/png', content: Buffer.from('new face').toString('base64') };
    const blob = (key: string): IAssetBlob => ({ key, size: 8, mimeType: 'image/png', checksum: key });

    /** A record as ContentService hands it out — only what the helpers read. */
    const record = (hid: string, values: Record<string, unknown>): Content =>
        ({ _hid: { toString: () => hid }, values: { _hid: hid, ...values } }) as unknown as Content;

    /** The build of any content schema: the values as given. */
    const passThroughSchema = { build: (values: Record<string, unknown>) => ({ values }) } as unknown as ContentSchema;

    it('drops the cached asset when new bytes replace the blob on the existing record', async () => {
        jest.spyOn(AssetTypeService.getInstance(), 'getAssetTypeById').mockReturnValue({} as AssetType);
        jest.spyOn(AssetService.getInstance(), 'storeBlob').mockResolvedValue(blob('new'));
        jest.spyOn(ContentService.getInstance(), 'getContentSchemaByName').mockReturnValue(passThroughSchema);
        jest.spyOn(ContentService.getInstance(), 'getByHerpId').mockResolvedValue(record(ICON_HID, { filename: 'icon.png', blob: blob('old') }));
        const update = jest.spyOn(ContentService.getInstance(), 'update').mockImplementation(async (_id: string, content: Content) => content);
        jest.spyOn(ThumbnailService.getInstance(), 'remove').mockResolvedValue(undefined);
        const invalidate = jest.spyOn(Resolver, 'invalidate');

        expect(await storeAppIcon(ICON, CREATOR, ICON_HID)).toBe(ICON_HID);

        expect(update).toHaveBeenCalledTimes(1);
        expect(invalidate).toHaveBeenCalledWith(ICON_HID);
    });

    // An app belongs to the instance, so a new icon asset lands in the default tenant, the oldest
    // one. Before there is a tenant the asset gets none.
    it('stores a new icon asset in the default tenant, and in none when there is no tenant', async () => {
        const TENANT = 'Content__system__tenants.5e46457051e6aab371ec7777';
        const NEW_ICON = 'Content__system__assets.5e46457051e6aab371ec8889';
        jest.spyOn(AssetTypeService.getInstance(), 'getAssetTypeById').mockReturnValue({} as AssetType);
        jest.spyOn(AssetService.getInstance(), 'storeBlob').mockResolvedValue(blob('new'));
        jest.spyOn(ContentService.getInstance(), 'getContentSchemaByName').mockReturnValue(passThroughSchema);
        const find = jest.spyOn(MongoAdapter.getInstance(), 'findDocuments')
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ _hid: TENANT }]);
        const create = jest.spyOn(ContentService.getInstance(), 'create')
            .mockImplementation(async (content: Content) => ({ ...content, _hid: { toString: () => NEW_ICON } }) as unknown as Content);

        expect(await storeAppIcon(ICON, CREATOR)).toBe(NEW_ICON);
        expect(await storeAppIcon(ICON, CREATOR)).toBe(NEW_ICON);

        const tenants = create.mock.calls.map((call) => (call[0] as unknown as { values: { tenant?: string } }).values.tenant);
        expect(tenants).toEqual([undefined, TENANT]);
        expect(find.mock.calls.map((call) => call[0])).toEqual(['system__tenants', 'system__tenants']);
    });

    it('drops the cached asset it discards', async () => {
        jest.spyOn(ContentService.getInstance(), 'deleteByNameAndId').mockResolvedValue(record(ICON_HID, {}));
        jest.spyOn(ThumbnailService.getInstance(), 'remove').mockResolvedValue(undefined);
        const invalidate = jest.spyOn(Resolver, 'invalidate');

        await discardIconAsset(ICON_HID);

        expect(invalidate).toHaveBeenCalledWith(ICON_HID);
    });

    it('finds only an asset that is on this instance and not deleted', async () => {
        const GONE = 'Content__system__assets.5e46457051e6aab371ec8881';
        const DELETED = 'Content__system__assets.5e46457051e6aab371ec8882';
        jest.spyOn(ContentService.getInstance(), 'getByHerpId').mockImplementation(async (hid) => {
            if (hid.toString() === GONE) {
                throw new Error('not found');
            }
            return record(hid.toString(), { deleted: hid.toString() === DELETED ? true : undefined });
        });

        expect(await findIconAsset(undefined)).toBeUndefined();
        expect(await findIconAsset(GONE)).toBeUndefined();
        expect(await findIconAsset(DELETED)).toBeUndefined();
        expect((await findIconAsset(ICON_HID))?.values._hid).toBe(ICON_HID);
    });

    // The asset on the record comes first. When it is not here, the avatar of the app user is
    // taken, but only an asset the app user created itself.
    it('reuses the recorded asset, or else the avatar asset the app user created', async () => {
        const AVATAR = 'Content__system__assets.5e46457051e6aab371ec8883';
        const here = new Map<string, Record<string, unknown>>([[AVATAR, { createdBy: CREATOR }]]);
        jest.spyOn(ContentService.getInstance(), 'getByHerpId').mockImplementation(async (hid) => {
            const values = here.get(hid.toString());
            if (!values) {
                throw new Error('not found');
            }
            return record(hid.toString(), values);
        });

        expect(await iconAssetToReuse(ICON_HID, CREATOR, AVATAR)).toBe(AVATAR);
        expect(await iconAssetToReuse(ICON_HID, CREATOR, undefined)).toBeUndefined();
        here.set(AVATAR, { createdBy: 'Content__system__users.5e46457051e6aab371ec7777' });
        expect(await iconAssetToReuse(ICON_HID, CREATOR, AVATAR)).toBeUndefined();
        here.set(ICON_HID, {});
        expect(await iconAssetToReuse(ICON_HID, CREATOR, AVATAR)).toBe(ICON_HID);
    });

    // An asset of another instance cannot be deleted here. That must not keep the reference alive.
    it('clears the avatar of the app user when the icon asset to remove is not on this instance', async () => {
        const user = test.createUser({ ...ContentGenerator.users.user(), email: 'shipping@herp.app', avatar: ICON_HID });
        jest.spyOn(UserService.getInstance(), 'getUserByEmail').mockResolvedValue(user);
        jest.spyOn(ContentService.getInstance(), 'getContentSchemaByName').mockReturnValue(passThroughSchema);
        jest.spyOn(ContentService.getInstance(), 'getByHerpId').mockRejectedValue(new Error('not found'));
        const remove = jest.spyOn(ContentService.getInstance(), 'deleteByNameAndId').mockRejectedValue(new Error('not found'));
        const update = jest.spyOn(ContentService.getInstance(), 'update').mockImplementation(async (_id: string, content: Content) => content);

        await expect(removeRecordedIcon('shipping@herp.app', ICON_HID)).resolves.toBeUndefined();

        expect(remove).not.toHaveBeenCalled();
        expect(update).toHaveBeenCalledTimes(1);
        expect((update.mock.calls[0][1] as unknown as { values: { avatar?: unknown } }).values.avatar).toBeNull();
    });

    it('drops the cached app user when its avatar changes', async () => {
        const user = test.createUser({ ...ContentGenerator.users.user(), email: 'shipping@herp.app' });
        jest.spyOn(UserService.getInstance(), 'getUserByEmail').mockResolvedValue(user);
        jest.spyOn(ContentService.getInstance(), 'getContentSchemaByName').mockReturnValue(passThroughSchema);
        const update = jest.spyOn(ContentService.getInstance(), 'update').mockImplementation(async (_id: string, content: Content) => content);
        const invalidate = jest.spyOn(Resolver, 'invalidate');

        await syncAppUserAvatar('shipping@herp.app', ICON_HID);

        expect(update).toHaveBeenCalledTimes(1);
        expect(invalidate).toHaveBeenCalledWith(user._hid.toString());
    });
});
