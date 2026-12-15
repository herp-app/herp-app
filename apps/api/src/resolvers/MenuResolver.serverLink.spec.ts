import { jest } from '@jest/globals';
import type { IMenu } from '../system/menu/Menu.js';
import type { IView } from '../system/views/View.js';
import MenuResolver from './MenuResolver.js';
import TestSetup from '../../test/TestSetup.js';
import ContentGenerator from '../../test/ContentGenerator.js';
import ConfigurationGenerator from '../../test/ConfigurationGenerator.js';
import { viewConfigType } from '../system/views/view.configType.js';
import { resolutionProbe } from '../../test/configTypes/probeDescriptors.js';
import ConfigTypeRegistry from '../system/configTypes/ConfigTypeRegistry.js';
import type { ConfigLinkable } from 'herp-types';
import MenuService from '../system/menu/MenuService.js';
import ViewService from '../system/views/ViewService.js';
import Resolver from '../system/resolver/Resolver.js';

/**
 * @file A menu's `action.link` against the Resolver's "server" gate. MenuResolver resolves a link
 * of any prefix and puts the populated document into its output. A link to a config type that only
 * server code may resolve stays a hid there. The gate belongs to the Resolver, not to the caller.
 * A linkable type is still populated, for example the built-in View or a probe registered as
 * linkable. The probe restates View, a type a menu may link, and is removed with `resetForTests`.
 */

describe('MenuResolver: action.link and the Resolver\'s "server" gate', () => {

    const test = new TestSetup();
    const registry = ConfigTypeRegistry.getInstance();

    let view: IView;
    let menu: IMenu;

    beforeAll(async () => {
        await test.beforeAll();
        // The users table view names system fields, which exist only once the setup has booted.
        view = ConfigurationGenerator.views.userTable();
        menu = ConfigurationGenerator.menus.menu(view._hid.toString(), { name: 'usersLink' });
        test.configurations.push(view, menu);
        await ViewService.getInstance().init();
        await MenuService.getInstance().init();
    });

    afterEach(async () => {
        registry.resetForTests();
        Resolver.clearCache();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    // A view menu needs read on the view's records too, else the menu is not offered at all.
    function reader() {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission('Menu', ['read']),
            ContentGenerator.users.permission('View', ['read']),
            ContentGenerator.users.permission('Content__system__users', ['read']),
        ]));
    }

    async function registerView(linkable: ConfigLinkable): Promise<void> {
        registry.resetForTests([resolutionProbe(viewConfigType, { linkable })]);
        await registry.loadRuntime();
    }

    async function linkOf(): Promise<unknown> {
        const fetched = await MenuResolver.getInstance().getMenuById(menu._hid.toString(), reader());
        return fetched?.action?.link;
    }


    it('the built-in View: the linked view is populated into the menu', async () => {
        expect(await linkOf()).toMatchObject({ _hid: view._hid.toString(), name: 'user_table' });
    });

    it('a view registered as linkable is populated the same way', async () => {
        await registerView(true);

        expect(await linkOf()).toMatchObject({ _hid: view._hid.toString(), name: 'user_table' });
    });

    it('a view registered as "server" stays the hid, and its owner is never asked', async () => {
        await registerView('server');
        const owner = jest.spyOn(ViewService.getInstance(), 'getViewById');

        try {
            expect(await linkOf()).toBe(view._hid.toString());
            expect(owner).not.toHaveBeenCalled();
        } finally {
            owner.mockRestore();
        }
    });
});
