import { jest } from '@jest/globals';
import type { Hid } from 'herp-types';
import type { IValues } from '../system/fields/BaseCollection.js';
import type { ILayout } from '../system/layout/Layout.js';
import type { IMenu } from '../system/menu/Menu.js';
import type { ITimeline } from '../system/timelines/Timeline.js';
import TestSetup from '../../test/TestSetup.js';
import ContentGenerator from '../../test/ContentGenerator.js';
import ConfigurationGenerator from '../../test/ConfigurationGenerator.js';
import { timelineConfigType } from '../system/timelines/timeline.configType.js';
import { resolutionProbe } from '../../test/configTypes/probeDescriptors.js';
import ConfigTypeRegistry from '../system/configTypes/ConfigTypeRegistry.js';
import { BUILT_IN_CONFIG_TYPES } from '../system/configTypes/builtInConfigTypes.js';
import SystemConfigurationService from '../system/configurations/SystemConfigurationService.js';
import DisplayService from '../system/displays/DisplayService.js';
import FormService from '../system/forms/FormService.js';
import LayoutService from '../system/layout/LayoutService.js';
import MenuService from '../system/menu/MenuService.js';
import HerpId from '../system/utils/idProvider/IdProvider.js';
import Resolver from '../system/resolver/Resolver.js';
import TimelineConfigService from '../system/timelines/TimelineConfigService.js';
import type User from '../system/user/User.js';
import DisplayResolver from './DisplayResolver.js';
import FormResolver from './FormResolver.js';
import LayoutResolver from './LayoutResolver.js';
import MenuResolver from './MenuResolver.js';

/**
 * @file Outputs that reference a timeline. Timeline is linkable "server", so only server code may
 * resolve it, and no client output may carry a populated timeline. A form and a display whose
 * layout slot holds a timeline element, the layout itself, a menu that opens that display, and a
 * menu whose stored `action.link` names a timeline are rendered through their resolvers, beside
 * every other built-in type. The menu schema refuses such a link, but MenuResolver resolves a link
 * of any prefix. The outputs are rendered in three registry states. Timeline is not registered,
 * registered as not linkable, or registered as the built-in type is now. All three render byte for
 * byte the same. The `timelineReference` and the forged link stay a hid string, and
 * TimelineConfigService is never asked. A probe registers Timeline as linkable true, beside the
 * same other built-in types. Its outputs differ, which proves that the comparison sees a populated
 * timeline.
 */

/** The outputs of one registry state, serialised as a client receives them. */
type Outputs = Record<'form' | 'display' | 'layout' | 'displayMenu' | 'linkMenu', string>;

describe('outputs that reference a timeline', () => {

    const test = new TestSetup();
    const registry = ConfigTypeRegistry.getInstance();
    /** Every built-in type but Timeline, which each registry state restates. */
    const others = BUILT_IN_CONFIG_TYPES.filter((descriptor) => descriptor !== timelineConfigType);

    const usersEntity = () => SystemConfigurationService.getInstance().getHid('entity', 'system', 'users');

    let timelineHid: string;
    // IForm / IDisplay still type a slot element as a hid; the stored shape is the element document.
    let form: IValues;
    let display: IValues;
    let layout: ILayout;
    let displayMenu: IMenu;
    let linkMenu: IMenu;
    let user: User;

    beforeAll(async () => {
        layout = { ...ConfigurationGenerator.layouts.oneColumn(), name: 'timeline_outputs_spec' };
        test.addConfiguration(layout);
        await test.beforeAll();

        timelineHid = new HerpId('Timeline').toString();
        const timeline: ITimeline = {
            _hid: timelineHid as Hid<'Timeline'>, type: 'timeline', bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            name: 'userFeed', label: 'User feed', target: usersEntity(), sources: { versions: true },
        } as ITimeline;
        // The slot shape of the his forms and displays (`slotId: timeline`, `element.timeline.timelineReference`).
        const layouts = [{
            layout: layout._hid,
            slots: [{ slotId: 'slot-main', element: { timeline: { timelineReference: timelineHid } } }],
        }];
        form = { ...ConfigurationGenerator.forms.user(), name: 'timeline_outputs_form', layouts };
        display = { ...ConfigurationGenerator.displays.user(), name: 'timeline_outputs_display', layouts };
        displayMenu = {
            ...ConfigurationGenerator.menus.menu(undefined, { name: 'timelineOutputsDisplay' }),
            action: { display: String(display._hid) },
        } as IMenu;
        linkMenu = ConfigurationGenerator.menus.menu(String(form._hid), { name: 'timelineOutputsLink' });
        test.configurations.push(timeline, form, display, displayMenu, linkMenu);

        await TimelineConfigService.getInstance().reload();
        await LayoutService.getInstance().init();
        await FormService.getInstance().init();
        await DisplayService.getInstance().init();
        await MenuService.getInstance().init();

        // A stored link to a timeline: the menu schema refuses one, so it is planted after the build.
        const stored = MenuService.getInstance().getMenuById(String(linkMenu._hid));
        if (!stored) {
            throw new Error('the link menu did not load');
        }
        stored.action.link = timelineHid as Hid;
        stored.values.action.link = timelineHid;

        user = test.createUser(ContentGenerator.users.user());
        // Loaded once, while its primed role is still cached: every render starts from an empty cache.
        await user.getRoles();
    });

    afterEach(async () => {
        registry.resetForTests();
        Resolver.clearCache();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });


    /** Every output rendered once, with a fresh Resolver cache. */
    async function render(): Promise<Outputs> {
        Resolver.clearCache();
        const outputs: Outputs = {
            form: JSON.stringify(await FormResolver.getInstance().getFormById(String(form._hid), user)),
            display: JSON.stringify(await DisplayResolver.getInstance().getDisplayById(String(display._hid), user)),
            layout: JSON.stringify(await LayoutResolver.getInstance().getLayoutById(String(layout._hid), user)),
            displayMenu: JSON.stringify(await MenuResolver.getInstance().getMenuById(String(displayMenu._hid), user)),
            linkMenu: JSON.stringify(await MenuResolver.getInstance().getMenuById(String(linkMenu._hid), user)),
        };
        Resolver.clearCache();
        return outputs;
    }

    /** The outputs with the registry holding `descriptors` (their schemas loaded), the owner's lookups counted. */
    async function renderWith(descriptors?: Parameters<ConfigTypeRegistry['resetForTests']>[0]): Promise<{ outputs: Outputs; asked: number }> {
        registry.resetForTests(descriptors);
        await registry.loadRuntime();
        const owner = jest.spyOn(TimelineConfigService.getInstance(), 'getTimelineById');
        try {
            return { outputs: await render(), asked: owner.mock.calls.length };
        } finally {
            owner.mockRestore();
        }
    }

    /** The slot element of the first layout of a form or display output. */
    function timelineElementOf(output: string): unknown {
        const parsed = JSON.parse(output) as { layouts: Array<{ slots: Array<{ element: { timeline: { timelineReference: unknown } } }> }> };
        return parsed.layouts[0].slots[0].element.timeline.timelineReference;
    }


    it('renders every output byte for byte the same: Timeline not registered, not linkable, and "server"', async () => {
        const unregistered = await renderWith(others);
        const notLinkable = await renderWith([...others, resolutionProbe(timelineConfigType, { linkable: false, cache: true })]);
        const builtIn = await renderWith();

        expect(registry.get('timeline')).toMatchObject({ linkable: 'server', cache: false });
        expect(builtIn.outputs).toEqual(unregistered.outputs);
        expect(builtIn.outputs).toEqual(notLinkable.outputs);
        expect([unregistered.asked, notLinkable.asked, builtIn.asked]).toEqual([0, 0, 0]);

        expect(timelineElementOf(builtIn.outputs.form)).toBe(timelineHid);
        expect(timelineElementOf(builtIn.outputs.display)).toBe(timelineHid);
        expect(JSON.parse(builtIn.outputs.layout)).toMatchObject({ _hid: String(layout._hid), name: 'timeline_outputs_spec' });
        expect(builtIn.outputs.layout).not.toContain(timelineHid);
        expect(JSON.parse(builtIn.outputs.displayMenu)).toMatchObject({ action: { display: { _hid: String(display._hid) } } });
        expect(JSON.parse(builtIn.outputs.linkMenu)).toMatchObject({ action: { link: timelineHid } });
    });

    it('a timeline registered as linkable true would be populated into them: the comparison sees it', async () => {
        const builtIn = await renderWith();
        const linkable = await renderWith([...others, resolutionProbe(timelineConfigType, { linkable: true })]);

        expect(linkable.asked).toBeGreaterThan(0);
        expect(timelineElementOf(linkable.outputs.form)).toMatchObject({ _hid: timelineHid, name: 'userFeed' });
        expect(timelineElementOf(linkable.outputs.display)).toMatchObject({ _hid: timelineHid, name: 'userFeed' });
        expect(JSON.parse(linkable.outputs.linkMenu)).toMatchObject({ action: { link: { _hid: timelineHid, name: 'userFeed' } } });
        expect(linkable.outputs.form).not.toBe(builtIn.outputs.form);
        expect(linkable.outputs.display).not.toBe(builtIn.outputs.display);
        expect(linkable.outputs.linkMenu).not.toBe(builtIn.outputs.linkMenu);
    });
});
