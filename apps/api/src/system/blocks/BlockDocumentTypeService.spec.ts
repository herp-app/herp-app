import { jest } from '@jest/globals';
import nconf from 'nconf';
import { appBlocksOf, blockTypes, defineDocumentType } from 'herp-blocks';
import { isolateAppService, setupApps } from '../../../test/appsHarness.js';
import type { IApp } from '../apps/model/App.js';
import AppService from '../apps/AppService.js';
import BlockDocumentType from './BlockDocumentType.js';
import BlockDocumentTypeService from './BlockDocumentTypeService.js';

/**
 * @file Spec of the document type registry: it offers the document types of the installed apps as
 * records with their block descriptors put back in, follows the app records without a reload,
 * finds one by hid and by name, lists with filter, sort and limit, and leaves out what an app
 * record holds in a broken shape or under a hid another app already has.
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
const { text, image, table, button } = blockTypes;

const offer = defineDocumentType()({
    _hid: 'BlockDocumentType.6ad0000000000000000002a1',
    name: 'print-svc/offer',
    label: 'Offer',
    description: 'An offer as a PDF.',
    capabilities: ['stylesheet'],
    blocks: { text, image, table },
});
const label = defineDocumentType()({
    _hid: 'BlockDocumentType.6ad0000000000000000002a2',
    name: 'print-svc/label',
    label: 'Address label',
    capabilities: ['stylesheet'],
    blocks: { text },
});
const mail = defineDocumentType()({
    _hid: 'BlockDocumentType.6ad0000000000000000002a3',
    name: 'mail-svc/template',
    label: 'Mail template',
    capabilities: ['roundImage'],
    blocks: { text, button },
});
const draft = defineDocumentType()({
    _hid: 'BlockDocumentType.6ad0000000000000000002a4',
    name: 'draft-svc/page',
    label: 'Draft page',
    capabilities: [],
    blocks: { text },
});

function app(hid: string, name: string, extra: Partial<IApp>): IApp {
    return { _hid: hid, type: 'app', bundle: BUNDLE, name, label: name, host: '127.0.0.1', port: 6100, version: '1.0.0', endpoints: [], ...extra } as IApp;
}

const PRINT = 'App.6ad0000000000000000002b1';
const MAIL = 'App.6ad0000000000000000002b2';
const DRAFT = 'App.6ad0000000000000000002b3';

describe('BlockDocumentTypeService', () => {

    isolateAppService();
    setupApps([
        app(PRINT, 'print-svc', { installed: true, blocks: appBlocksOf([offer, label]) }),
        app(MAIL, 'mail-svc', { installed: true, blocks: appBlocksOf([mail]) }),
        // Registered, but nobody installed it: its document types are not offered.
        app(DRAFT, 'draft-svc', { blocks: appBlocksOf([draft]) }),
        // An installed app that renders no documents.
        app('App.6ad0000000000000000002b4', 'plain-svc', { installed: true }),
    ]);

    let appService: AppService;
    let service: BlockDocumentTypeService;
    let logged: jest.SpiedFunction<typeof console.error>;
    let consoleLogging: unknown;

    beforeEach(async () => {
        // The one service every reader of this spec shares, so the registry reads the same records.
        appService = new AppService();
        (AppService.getInstance as jest.Mock).mockImplementation(() => appService);
        await appService.init();
        service = new BlockDocumentTypeService();
        consoleLogging = nconf.get('server:consoleLogging');
        nconf.set('server:consoleLogging', true);
        logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        logged.mockRestore();
        nconf.set('server:consoleLogging', consoleLogging);
    });

    const names = () => service.getDocumentTypes().data.map((documentType) => documentType.name).sort();

    it('offers the document types of the installed apps', () => {
        const list = service.getDocumentTypes();

        expect(names()).toEqual(['mail-svc/template', 'print-svc/label', 'print-svc/offer']);
        expect(list.length).toBe(3);
        expect(list.data.every((documentType) => documentType instanceof BlockDocumentType)).toBe(true);
    });

    it('builds a record with the app, its bundle and the block descriptors put back in', () => {
        const documentType = service.getDocumentTypeByName('print-svc/offer');

        expect(documentType?.values).toMatchObject({
            _hid: 'BlockDocumentType.6ad0000000000000000002a1',
            type: 'blockDocumentType',
            bundle: BUNDLE,
            name: 'print-svc/offer',
            label: 'Offer',
            description: 'An offer as a PDF.',
            app: PRINT,
            capabilities: ['stylesheet'],
        });
        expect(Object.keys(documentType?.values.blocks ?? {})).toEqual(['text', 'image', 'table']);
        expect(documentType?.values.blocks.table).toEqual(JSON.parse(JSON.stringify(table)));
    });

    it('finds a document type by hid and by name, and nothing for what no installed app registered', () => {
        expect(service.getDocumentTypeById('BlockDocumentType.6ad0000000000000000002a3')?.name).toBe('mail-svc/template');
        expect(service.getDocumentTypeByName('print-svc/label')?._hid.toString()).toBe('BlockDocumentType.6ad0000000000000000002a2');
        expect(service.getDocumentTypeById('BlockDocumentType.6ad0000000000000000002a4')).toBeUndefined();
        expect(service.getDocumentTypeByName('draft-svc/page')).toBeUndefined();
        expect(service.getDocumentTypeByName('constructor')).toBeUndefined();
    });

    it('lists with filter, sort, skip and limit', () => {
        const ofPrint = service.getDocumentTypes({ filter: { app: PRINT }, sort: { name: 1 } });
        expect(ofPrint.data.map((documentType) => documentType.name)).toEqual(['print-svc/label', 'print-svc/offer']);
        expect(ofPrint.length).toBe(2);

        const page = service.getDocumentTypes({ sort: { name: -1 }, skip: 1, limit: 1 });
        expect(page.data.map((documentType) => documentType.name)).toEqual(['print-svc/label']);
        expect(page.length).toBe(3);

        expect(service.getDocumentTypes({ filter: { capabilities: 'roundImage' } }).data.map((documentType) => documentType.name)).toEqual(['mail-svc/template']);
    });

    it('follows the app records: a new registration and an install show up without a reload', async () => {
        expect(names()).toEqual(['mail-svc/template', 'print-svc/label', 'print-svc/offer']);

        // The installed app starts again and renders one document type less.
        const print = appService.getAppById(PRINT)!;
        await appService.registerApp({ ...print.values, blocks: appBlocksOf([label]) }, 'print-svc@herp.app');
        expect(names()).toEqual(['mail-svc/template', 'print-svc/label']);

        // The registered app gets installed.
        await appService.writeApp(appService.getAppById(DRAFT)!, { installed: true });
        expect(names()).toEqual(['draft-svc/page', 'mail-svc/template', 'print-svc/label']);
    });

    it('gives the same record again as long as the app record did not change', () => {
        expect(service.getDocumentTypeByName('print-svc/offer')).toBe(service.getDocumentTypeByName('print-svc/offer'));
    });

    it('keeps the first app when a second one registers a document type under the same hid', async () => {
        const draftApp = appService.getAppById(DRAFT)!;
        const copy = appBlocksOf([{ ...draft, _hid: offer._hid }]);
        await appService.writeApp(draftApp, { installed: true, blocks: copy });

        expect(service.getDocumentTypeById(offer._hid)?.name).toBe('print-svc/offer');
        expect(names()).toEqual(['mail-svc/template', 'print-svc/label', 'print-svc/offer']);
        // Said once, not with every read.
        service.getDocumentTypes();
        const reports = logged.mock.calls.filter(([message]) => String(message).includes('draft-svc/page'));
        expect(reports).toHaveLength(1);
        expect(String(reports[0]?.[0])).toMatch(/hid .* already belongs to print-svc\/offer/);
    });

    it('leaves out a block registration that is not in shape, and keeps offering the others', async () => {
        const mailApp = appService.getAppById(MAIL)!;
        // As a hand-edited record file could hold it: the registration itself would have refused it.
        await appService.writeApp(mailApp, { blocks: { types: {}, documentTypes: [{ name: 'mail-svc/template' }] } as unknown as IApp['blocks'] });

        expect(names()).toEqual(['print-svc/label', 'print-svc/offer']);
        service.getDocumentTypes();
        const reports = logged.mock.calls.filter(([message]) => String(message).includes('mail-svc'));
        expect(reports).toHaveLength(1);
        expect(String(reports[0]?.[0])).toMatch(/block registration of the app mail-svc is ignored/);
    });
});
