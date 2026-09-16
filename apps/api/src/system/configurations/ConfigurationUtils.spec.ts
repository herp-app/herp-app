import { jest } from '@jest/globals';
import Schema from '../schemas/Schema.js';
import ConfigurationDAO from './ConfigurationDAO.js';
import { rebuildRegistry, setConfiguration } from './ConfigurationUtils.js';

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
});
