import { SYSTEM_DASHBOARD_HID, SYSTEM_MENU_HID } from 'herp-types';
import TestSetup from '../../../test/TestSetup.js';
import systemDashboardConfiguration from './systemDashboardConfiguration.js';
import DashboardService from '../dashboards/DashboardService.js';
import LayoutService from '../layout/LayoutService.js';
import MenuService from '../menu/MenuService.js';

/**
 * @file Tests of the System dashboard's built-in configuration: the dashboard, its layout slots and
 * the System menu build through their real schemas at boot.
 */

/**
 * The boot path, exactly: register the System Manager's system configurations, then let the
 * three owning apps build them through their real schemas. This is the test that catches a
 * config the schema refuses (e.g. the empty-slots dashboard that once failed the whole boot)
 * before a real instance does.
 */
describe('systemDashboardConfiguration', () => {
    const test = new TestSetup();

    beforeAll(async () => {
        // Before test.beforeAll(): external system configurations only take effect when they are
        // registered before SystemConfigurationService.init(), the same rule bootstrap follows.
        systemDashboardConfiguration();
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it('dashboard, layout and menu build through their schemas at boot', async () => {
        await LayoutService.getInstance().init();
        await DashboardService.getInstance().init();
        await MenuService.getInstance().init();

        const dashboard = DashboardService.getInstance().getDashboardById(SYSTEM_DASHBOARD_HID);
        expect(dashboard).toBeDefined();
        expect(String(dashboard.values.label)).toBe('System');

        const layouts = dashboard.values.layouts as Array<{ layout: string; slots: Array<{ slotId: string }> }>;
        expect(layouts).toHaveLength(1);
        // The placeholder placement the schema demands — replaced by the web's code override.
        expect(layouts[0].slots.map((slot) => slot.slotId)).toEqual(['core']);

        const layout = LayoutService.getInstance().getLayouts().data.find(
            (entry) => entry._hid.toString() === layouts[0].layout,
        );
        expect(layout).toBeDefined();
        // The slots the web fills with code widgets come first, `cloud` among them; the
        // designer's spare slots follow.
        const root = layout.values.root as { elements: Array<{ slot?: { id: string } }> };
        expect(root.elements.map((element) => element.slot?.id)).toEqual(['core', 'actions', 'search', 'cloud', 'counters', 'secrets', 'left', 'right']);

        const menu = MenuService.getInstance().getMenus().data.find(
            (entry) => entry._hid.toString() === SYSTEM_MENU_HID,
        );
        expect(menu).toBeDefined();
        expect(String(menu?.values.label)).toBe('System');
        expect(String((menu?.values.action as { link?: string })?.link ?? '')).toBe(SYSTEM_DASHBOARD_HID);
    });
});
