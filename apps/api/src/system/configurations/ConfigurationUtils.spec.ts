import { jest } from '@jest/globals';
import type { IValues } from '../fields/BaseCollection.js';
import Schema from '../schemas/Schema.js';
import TenantService from '../tenants/TenantService.js';
import ConfigurationDAO from './ConfigurationDAO.js';
import { rebuildRegistry, setConfiguration } from './ConfigurationUtils.js';

/**
 * @file Specs of the two helpers every config service loads with: `rebuildRegistry`, which empties
 * a registry before its rebuild and restores it when the rebuild fails, and `setConfiguration`,
 * where a configuration file replaces the system seed it overrides instead of merging into it, also
 * when both carry placements under different stable ids. setConfiguration runs the preparation pass
 * of its schema first, so a dateRange without a zone in a file gets the zone of the default tenant
 * and the file is written back with it.
 */

/**
 * What every config service's `reload()` is built on. The two properties that matter are that the
 * registry is emptied before the rebuild — `init()` pushes the system-seeded configurations
 * unconditionally, so without it each would be present twice — and that a failed rebuild leaves the
 * old contents rather than nothing, because an empty registry is far worse than an outdated one.
 */
describe('rebuildRegistry', () => {

    it('replaces the contents with what the rebuild produced', async () => {
        const registry: Array<string> = ['old', 'stale'];

        await rebuildRegistry([registry], async () => {
            registry.push('fresh');
        });

        expect(registry).toEqual(['fresh']);
    });


    // The whole reason for emptying first: init() re-pushes the system configurations every time.
    it('does not leave the previous entries behind for the rebuild to duplicate', async () => {
        const registry: Array<string> = ['system-menu'];

        await rebuildRegistry([registry], async () => {
            registry.push('system-menu');
        });

        expect(registry).toEqual(['system-menu']);
    });


    it('restores the previous contents when the rebuild throws', async () => {
        const registry: Array<string> = ['a', 'b'];

        await expect(rebuildRegistry([registry], async () => {
            registry.push('half');
            throw new Error('a dependency could not be resolved');
        })).rejects.toThrow('a dependency could not be resolved');

        expect(registry).toEqual(['a', 'b']);
    });


    // An app may own more than one — LayoutService holds layouts and embedded layouts — and a
    // failure has to put back all of them, not the first.
    it('handles several registries as one unit', async () => {
        const layouts: Array<string> = ['layout'];
        const embedded: Array<string> = ['embedded'];

        await expect(rebuildRegistry([layouts, embedded], async () => {
            layouts.push('new-layout');
            throw new Error('nope');
        })).rejects.toThrow('nope');

        expect(layouts).toEqual(['layout']);
        expect(embedded).toEqual(['embedded']);
    });


    // Callers hold the array instance for the life of the process — an app's getter returns it
    // directly — so it must be emptied in place, never replaced.
    it('keeps the array instance the callers hold', async () => {
        const registry: Array<string> = ['old'];
        const held = registry;

        await rebuildRegistry([registry], async () => {
            registry.push('fresh');
        });

        expect(held).toBe(registry);
        expect(held).toEqual(['fresh']);
    });
});

/**
 * A configuration file overriding a system-seeded configuration replaces it. Built as an update
 * onto the seed it would merge instead — list items by index, document keys kept — so a seed
 * placement's `condition` leaked into the file's placement at the same index.
 */
describe('setConfiguration', () => {
    const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
    const field = (fieldType: string, extra: Record<string, unknown> = {}) =>
        ({ type: "field" as const, name: "test", bundle: BUNDLE, fieldType, label: fieldType, optional: true, ...extra });
    const schema = new Schema("Dashboard").load({
        name: field("string"),
        label: field("string"),
        slots: field("multiple", {
            items: field("document", {
                fields: {
                    slotId: field("string"),
                    condition: field("document", { fields: { filter: field("string") } }),
                },
            }),
        }),
    });
    const seededSchema = new Schema("Dashboard").load(schema.getDefinition()).protectFields(["name"]);

    beforeEach(() => {
        jest.spyOn(ConfigurationDAO.getInstance(), "set").mockResolvedValue(undefined);
    });

    it('replaces the seed instead of merging into it, keeping only the protected fields', async () => {
        const seed = seededSchema.build({
            _hid: "Dashboard.6b0000000000000000000401",
            name: "dashboardHome",
            label: "Home",
            slots: [{ slotId: "left", condition: { filter: '{"fields":{"ctx_currentHour":{"$gt":1}}}' } }],
        });
        const list = [seed];

        await setConfiguration(
            { _hid: "Dashboard.6b0000000000000000000401", name: "renamed", label: "Home (his)", slots: [{ slotId: "interesting-orders" }] },
            schema,
            list,
            (item) => String(item._hid) === "Dashboard.6b0000000000000000000401",
        );

        expect(list).toHaveLength(1);
        expect(list[0].values.label).toBe("Home (his)");
        expect(list[0].values.name).toBe("dashboardHome");
        expect(list[0].values.slots).toEqual([{ slotId: "interesting-orders" }]);
    });

    // The seeds carry fixed placement ids, a file that overrides one carries the ids its instance
    // made. The file is found by the hid of the configuration, never by its placements, so
    // differing ids add nothing: the placements are the file's alone.
    it('takes the placements of the file alone when the seed has the same ones under other stable ids', async () => {
        const withIds = new Schema("Dashboard").load({
            name: field("string"),
            label: field("string"),
            slots: field("multiple", {
                options: { stableItemIds: true },
                items: field("document", { fields: { slotId: field("string") } }),
            }),
        });
        const seed = new Schema("Dashboard").load(withIds.getDefinition()).protectFields(["name"]).build({
            _hid: "Dashboard.6b0000000000000000000401",
            name: "dashboardHome",
            label: "Home",
            slots: [{ _hid: "Item.aaaaaaaaaaaaaaaaaaaaaaaa", slotId: "left" }, { _hid: "Item.bbbbbbbbbbbbbbbbbbbbbbbb", slotId: "latest-changes" }],
        });
        const list = [seed];
        const fileSlots = [{ _hid: "Item.cccccccccccccccccccccccc", slotId: "left" }, { _hid: "Item.dddddddddddddddddddddddd", slotId: "interesting-orders" }];

        await setConfiguration(
            { _hid: "Dashboard.6b0000000000000000000401", name: "dashboardHome", label: "Home (his)", slots: fileSlots },
            withIds,
            list,
            (item) => String(item._hid) === "Dashboard.6b0000000000000000000401",
        );

        expect(list).toHaveLength(1);
        expect(list[0].values.slots).toEqual(fileSlots);
        // The file has every id, so nothing is generated and nothing is written back.
        expect(ConfigurationDAO.getInstance().set).not.toHaveBeenCalled();
    });
});

/**
 * A configuration file is a write path too. The preparation pass runs before the build, so a field
 * that needs asynchronous work gets it. A file has no tenant, so a dateRange without a zone gets
 * the zone of the default tenant, and the file is written back with the zone and the moments.
 */
describe('setConfiguration preparation', () => {
    const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
    const schema = new Schema("Holiday").load({
        name: { type: "field", name: "name", bundle: BUNDLE, fieldType: "string", label: "Name", optional: true },
        range: { type: "field", name: "range", bundle: BUNDLE, fieldType: "dateRange", label: "Range", optional: true },
    });

    beforeEach(() => {
        jest.spyOn(ConfigurationDAO.getInstance(), "set").mockResolvedValue(undefined);
        jest.spyOn(TenantService.getInstance(), "getTimeZone").mockImplementation(async (hid?: string) => hid ? undefined : "Europe/Berlin");
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('gives a dateRange without a zone the zone of the default tenant and writes it back', async () => {
        const list: Array<ReturnType<typeof schema.build>> = [];

        await setConfiguration(
            { _hid: "Holiday.6b0602fcab803abdecf7fa82", name: "winter", range: { startLocal: "2026-12-24T09:00", endLocal: "2026-12-24T12:00" } },
            schema,
            list,
            (item) => String(item._hid) === "Holiday.6b0602fcab803abdecf7fa82",
        );

        expect(list).toHaveLength(1);
        const range = list[0].values.range as IValues;
        expect(range.timeZone).toBe("Europe/Berlin");
        expect(range.start).toEqual(new Date("2026-12-24T08:00:00.000Z"));
        const written = jest.mocked(ConfigurationDAO.getInstance().set).mock.calls[0]?.[0] as IValues | undefined;
        expect((written?.range as IValues | undefined)?.timeZone).toBe("Europe/Berlin");
    });
});
