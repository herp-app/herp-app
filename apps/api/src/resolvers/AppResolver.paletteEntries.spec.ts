import { jest } from '@jest/globals';
import AppResolver from './AppResolver.js';
import TestSetup from '../../test/TestSetup.js';
import ContentGenerator from '../../test/ContentGenerator.js';
import AppService from '../system/apps/AppService.js';
import AppSchema from '../system/apps/model/AppSchema.js';
import type { IApp } from '../system/apps/model/App.js';

/**
 * @file Spec of the palette entries the web gets (`AppResolver.getPaletteEntries`): the entries of
 * installed apps the user may read under the existing right List apps, with the url of the panel
 * bundle under the app's UI root and the installed version in it, and the entry's command and
 * weight when it has them. A user without that right gets an
 * empty list instead of an error, so the palette just lists no entry. A read right filtered to one
 * app shows only that app's entries, and an app that is not installed or is deleted shows none.
 */

describe('AppResolver palette entries', () => {
    const test = new TestSetup();

    function app(values: Partial<IApp>): ReturnType<AppSchema['build']> {
        return new AppSchema().build({
            _hid: 'App.6ae000000000000000000001',
            type: 'app',
            name: 'helper.herp.app',
            label: 'Helper',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            host: 'helper',
            port: 6100,
            version: '1.1.0',
            installed: true,
            installedVersion: '1.0.0',
            endpoints: [
                { node: { path: '/nodes/calculate' } },
                { paletteEntry: { name: 'ask', label: 'Ask the helper', icon: 'help', entry: 'widgets/palette.js' } },
            ],
            ...values,
        });
    }

    /**
     * The record as a soft delete writes it. AppSchema has no `deleted` field and a removal takes
     * the app out of the list, so it is set after the build: the guard holds should one stay there.
     */
    function softDeleted(built: ReturnType<AppSchema['build']>): ReturnType<AppSchema['build']> {
        built.values.deleted = true;
        return built;
    }

    /** Built after the setup: the schema needs the system fields. */
    let apps: Array<ReturnType<AppSchema['build']>> = [];

    beforeAll(async () => {
        await test.beforeAll();
        apps = [
            app({}),
            app({
                _hid: 'App.6ae000000000000000000002',
                name: 'other',
                label: 'Other',
                endpoints: [{ paletteEntry: { name: 'note', label: 'Write a note', entry: 'panel.js', export: 'NotePanel', command: 'note', weight: 250 } }],
            }),
            app({ _hid: 'App.6ae000000000000000000003', name: 'fresh', installed: false }),
            softDeleted(app({ _hid: 'App.6ae000000000000000000004', name: 'gone' })),
        ];
    });

    beforeEach(async () => {
        await test.beforeEach();
        jest.spyOn(AppService.getInstance(), 'getApps').mockReturnValue({ data: apps, length: apps.length });
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it('lists the entries of the installed apps the user may read, with the url of the panel bundle', async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission('App', ['read']),
        ]));

        const entries = await AppResolver.getInstance().getPaletteEntries(user);

        expect(entries).toEqual({
            length: 2,
            data: [
                {
                    id: 'App.6ae000000000000000000001/ask',
                    app: 'App.6ae000000000000000000001',
                    appName: 'helper.herp.app',
                    name: 'ask',
                    label: 'Ask the helper',
                    icon: 'help',
                    url: '/apps/helper-herp-app/ui/widgets/palette.js?v=1.0.0',
                },
                {
                    id: 'App.6ae000000000000000000002/note',
                    app: 'App.6ae000000000000000000002',
                    appName: 'other',
                    name: 'note',
                    label: 'Write a note',
                    url: '/apps/other/ui/panel.js?v=1.0.0',
                    export: 'NotePanel',
                    command: 'note',
                    weight: 250,
                },
            ],
        });
    });

    it('lists nothing, without an error, for a user without the right List apps', async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission('Content__system__users', ['read']),
        ]));

        await expect(AppResolver.getInstance().getPaletteEntries(user)).resolves.toEqual({ data: [], length: 0 });
    });

    it('lists only the entries of the apps a filtered read right reaches', async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission('App', ['read'], { filter: JSON.stringify({ name: { $eq: 'other' } }) }),
        ]));

        const entries = await AppResolver.getInstance().getPaletteEntries(user);

        expect(entries.data.map((entry) => entry.id)).toEqual(['App.6ae000000000000000000002/note']);
    });
});
