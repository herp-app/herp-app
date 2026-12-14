import { hidPattern } from 'herp-types';
import { layoutTreeSlotIds, pageAreaViolations, sidebarRailSlotIds, sidebarRailViolations } from 'herp-types/utils';
import { SYSTEM_PAGE_LAYOUTS } from './systemPageLayouts.js';

/**
 * @file Specs of the built-in page types: a simple record page, a card, a row, an embedded record and
 * a detail page. Each is a template layout of the system bundle with a stable hid and the area names
 * configurations place into; only the two record pages have a sidebar rail (actions first, then the
 * activity), the others always sit inside another page or a dialog. The detail page places its cards
 * per page (container placements) in a wide and a narrow column.
 */

const byName = (name: string) => {
    const layout = SYSTEM_PAGE_LAYOUTS.find((entry) => entry.name === name);
    if (!layout) throw new Error(`no system page layout ${name}`);
    return layout;
};

describe('system page layouts', () => {
    it('are five template layouts of the system bundle with stable, distinct hids', () => {
        expect(SYSTEM_PAGE_LAYOUTS.map((layout) => layout.name)).toEqual(['record_simple', 'record_card', 'record_row', 'record_embedded', 'record_detail']);
        const hids = SYSTEM_PAGE_LAYOUTS.map((layout) => String(layout._hid));
        expect(new Set(hids).size).toBe(5);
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
        expect(layoutTreeSlotIds(byName('record_detail').root)).toEqual(['header-media', 'header-chips', 'facts', 'main', 'side']);
    });

    it('put the detail page into a wide and a narrow column, the media and the chips into the page header', () => {
        const root = byName('record_detail').root;
        expect(pageAreaViolations(root)).toEqual([]);
        const columns = root.elements.find((element) => 'region' in element && element.region.id === 'region-columns');
        expect(columns && 'region' in columns ? columns.region.columns?.map((column) => column.span) : undefined).toEqual([8, 4]);
    });

    it('give only the record pages a sidebar rail, actions before the activity, by the rail rule', () => {
        for (const name of ['record_simple', 'record_detail']) {
            const page = byName(name);
            expect(page.sidebarRail?.enabled).toBe(true);
            expect(sidebarRailSlotIds(page.sidebarRail)).toEqual(['actions', 'timeline']);
            expect(sidebarRailViolations(page.root, page.sidebarRail)).toEqual([]);
        }
        for (const name of ['record_card', 'record_row', 'record_embedded']) {
            expect(byName(name).sidebarRail).toBeUndefined();
        }
    });
});
