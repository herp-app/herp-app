import { hidPattern } from 'herp-types';
import { layoutTreeSlotIds, sidebarRailSlotIds, sidebarRailViolations } from 'herp-types/utils';
import { SYSTEM_PAGE_LAYOUTS } from './systemPageLayouts.js';

/**
 * @file Specs of the built-in page types (handover 10.3): a simple record page, a card, a row and an
 * embedded record. Each is a template layout of the system bundle with a stable hid and the area
 * names configurations place into; only the record page has a sidebar rail (actions first, then the
 * activity), the others always sit inside another page or a dialog.
 */

const byName = (name: string) => {
    const layout = SYSTEM_PAGE_LAYOUTS.find((entry) => entry.name === name);
    if (!layout) throw new Error(`no system page layout ${name}`);
    return layout;
};

describe('system page layouts', () => {
    it('are four template layouts of the system bundle with stable, distinct hids', () => {
        expect(SYSTEM_PAGE_LAYOUTS.map((layout) => layout.name)).toEqual(['record_simple', 'record_card', 'record_row', 'record_embedded']);
        const hids = SYSTEM_PAGE_LAYOUTS.map((layout) => String(layout._hid));
        expect(new Set(hids).size).toBe(4);
        for (const layout of SYSTEM_PAGE_LAYOUTS) {
            expect(String(layout._hid)).toMatch(hidPattern('Layout'));
            expect(layout.bundle).toBe('Bundle.60225c7f7b6d3248e45a5f00');
            expect(layout.template).toBe(true);
        }
    });

    it('offer the area names configurations place into', () => {
        expect(layoutTreeSlotIds(byName('record_simple').root)).toEqual(['header-chips', 'details']);
        expect(layoutTreeSlotIds(byName('record_card').root)).toEqual(['title', 'subtitle', 'chips', 'facts', 'footer']);
        expect(layoutTreeSlotIds(byName('record_row').root)).toEqual(['title', 'meta', 'details']);
        expect(layoutTreeSlotIds(byName('record_embedded').root)).toEqual(['title', 'facts', 'main']);
    });

    it('give only the record page a sidebar rail, actions before the activity, by the rail rule', () => {
        const page = byName('record_simple');
        expect(page.sidebarRail?.enabled).toBe(true);
        expect(sidebarRailSlotIds(page.sidebarRail)).toEqual(['actions', 'timeline']);
        expect(sidebarRailViolations(page.root, page.sidebarRail)).toEqual([]);
        for (const name of ['record_card', 'record_row', 'record_embedded']) {
            expect(byName(name).sidebarRail).toBeUndefined();
        }
    });
});
