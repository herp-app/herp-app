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
import { discardIconAsset, storeAppIcon, syncAppUserAvatar } from './appIcon.js';

/**
 * @file Unit tests of the app icon helpers: replacing, discarding and pointing the app user's
 * avatar at an icon asset each drop the record the Resolver may have cached — these writes go past
 * the content events that would invalidate it.
 */

describe('app icon', () => {

    const test = new TestSetup();

    beforeAll(async () => { await test.beforeAll(); });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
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

    it('drops the cached asset it discards', async () => {
        jest.spyOn(ContentService.getInstance(), 'deleteByNameAndId').mockResolvedValue(record(ICON_HID, {}));
        jest.spyOn(ThumbnailService.getInstance(), 'remove').mockResolvedValue(undefined);
        const invalidate = jest.spyOn(Resolver, 'invalidate');

        await discardIconAsset(ICON_HID);

        expect(invalidate).toHaveBeenCalledWith(ICON_HID);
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
