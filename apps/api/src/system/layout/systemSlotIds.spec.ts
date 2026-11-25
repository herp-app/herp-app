import TestSetup from '../../../test/TestSetup.js';
import SystemConfigurationService from '../configurations/SystemConfigurationService.js';

/**
 * @file Spec that every placement the core seeds in code carries a stable id. The forms, displays
 * and dashboards of the system configurations are no files, so nothing writes an id back for them:
 * a placement seeded without one would get another id on every start and in every process. Each
 * seeded placement names its `_hid` (`Item.<24 hex>`, made with `herp-cli hid`), and no two share one.
 */

type Seeded = { _hid?: unknown; name?: unknown; layouts?: Array<{ slots?: Array<{ _hid?: unknown; slotId?: unknown }> }> };

describe('placements of the system configurations', () => {
    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it('each carry a stable id of their own', () => {
        const seen = new Map<string, string>();
        const problems: Array<string> = [];
        let placements = 0;

        for (const type of ['form', 'display', 'dashboard']) {
            for (const entry of SystemConfigurationService.getInstance().getConfigurationsByType(type)) {
                const configuration = entry.configuration as Seeded;
                for (const slot of (configuration.layouts ?? []).flatMap((layout) => layout.slots ?? [])) {
                    placements += 1;
                    const where = `${type} "${String(configuration.name)}", slot "${String(slot.slotId)}"`;
                    const id = typeof slot._hid === 'string' ? slot._hid : '';
                    if (!/^Item\.[0-9a-f]{24}$/.test(id)) {
                        problems.push(`${where} has no stable id`);
                    } else if (seen.has(id)) {
                        problems.push(`${where} shares ${id} with ${seen.get(id)}`);
                    } else {
                        seen.set(id, where);
                    }
                }
            }
        }

        expect(problems).toEqual([]);
        // The seeds do place something: an empty walk would prove nothing.
        expect(placements).toBeGreaterThan(40);
    });
});
