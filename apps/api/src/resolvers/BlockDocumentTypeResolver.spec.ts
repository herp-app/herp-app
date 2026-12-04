import { jest } from '@jest/globals';
import { appBlocksOf, blockTypes, defineDocumentType } from 'herp-blocks';
import { isolateAppService, setupApps } from '../../test/appsHarness.js';
import ContentGenerator from '../../test/ContentGenerator.js';
import type { IApp } from '../system/apps/model/App.js';
import AppService from '../system/apps/AppService.js';
import PermissionError from '../system/permissions/PermissionError.js';
import PermissionService from '../system/permissions/PermissionService.js';
import BlockDocumentType from '../system/blocks/BlockDocumentType.js';
import BlockDocumentTypeResolver from './BlockDocumentTypeResolver.js';

/**
 * @file Spec of the resolver of the document type registry: a user with the read right on
 * BlockDocumentType lists and reads the document types of the installed apps as plain values,
 * anybody else is refused, and the right is in the catalogue of permissions.
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
const APP = 'App.6ad0000000000000000003b1';
const { text, image } = blockTypes;

const offer = defineDocumentType()({
    _hid: 'BlockDocumentType.6ad0000000000000000003a1',
    name: 'print-svc/offer',
    label: 'Offer',
    capabilities: ['stylesheet'],
    blocks: { text, image },
});
const label = defineDocumentType()({
    _hid: 'BlockDocumentType.6ad0000000000000000003a2',
    name: 'print-svc/label',
    label: 'Address label',
    capabilities: [],
    blocks: { text },
});

describe('BlockDocumentTypeResolver', () => {

    isolateAppService();
    const test = setupApps([{
        _hid: APP, type: 'app', bundle: BUNDLE, name: 'print-svc', label: 'Print', host: '127.0.0.1', port: 6100, version: '1.0.0',
        endpoints: [], installed: true, blocks: appBlocksOf([offer, label]),
    } as IApp]);

    const resolver = BlockDocumentTypeResolver.getInstance();

    beforeEach(async () => {
        const appService = new AppService();
        (AppService.getInstance as jest.Mock).mockImplementation(() => appService);
        await appService.init();
    });

    const reader = () => test.createUser(ContentGenerator.users.user([
        ContentGenerator.users.permission('BlockDocumentType', ['read']),
    ]));
    const stranger = () => test.createUser(ContentGenerator.users.user([
        ContentGenerator.users.permission('FieldWidget', ['read']),
    ]));

    it('has its read right in the catalogue of permissions', () => {
        const rights = PermissionService.getInstance().getPermissions().filter((permission) => permission.schemaName === 'BlockDocumentType');
        expect(rights.map((permission) => permission.actions)).toEqual([['read']]);
    });

    it('lists the document types as plain values for a user with the read right', async () => {
        const list = await resolver.getDocumentTypes({ user: reader(), sort: { name: 1 } });

        expect(list.length).toBe(2);
        expect(list.data.map((documentType) => documentType.name)).toEqual(['print-svc/label', 'print-svc/offer']);
        expect(list.data.some((documentType) => documentType instanceof BlockDocumentType)).toBe(false);
        expect(list.data[1]).toMatchObject({
            _hid: 'BlockDocumentType.6ad0000000000000000003a1', type: 'blockDocumentType', app: APP, capabilities: ['stylesheet'],
        });
        expect(Object.keys(list.data[1]?.blocks ?? {})).toEqual(['text', 'image']);
    });

    it('passes filter, skip and limit on', async () => {
        const filtered = await resolver.getDocumentTypes({ user: reader(), filter: { name: 'print-svc/offer' } });
        expect(filtered.data.map((documentType) => documentType.name)).toEqual(['print-svc/offer']);
        expect(filtered.length).toBe(1);

        const page = await resolver.getDocumentTypes({ user: reader(), sort: { name: 1 }, skip: 1, limit: 1 });
        expect(page.data.map((documentType) => documentType.name)).toEqual(['print-svc/offer']);
        expect(page.length).toBe(2);
    });

    it('reads one document type by its hid, and answers nothing for a hid nobody registered', async () => {
        const found = await resolver.getDocumentTypeById('BlockDocumentType.6ad0000000000000000003a2', reader());
        expect(found).toMatchObject({ name: 'print-svc/label', label: 'Address label', app: APP });

        expect(await resolver.getDocumentTypeById('BlockDocumentType.6ad0000000000000000003ff', reader())).toBeUndefined();
    });

    it('refuses a user without the read right', async () => {
        await expect(resolver.getDocumentTypes({ user: stranger() })).rejects.toThrow(PermissionError);
        await expect(resolver.getDocumentTypeById('BlockDocumentType.6ad0000000000000000003a1', stranger())).rejects.toThrow(PermissionError);
    });
});
