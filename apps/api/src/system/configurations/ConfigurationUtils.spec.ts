import { rebuildRegistry } from './ConfigurationUtils.js';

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


    // A service may own more than one — LayoutService holds layouts and embedded layouts — and a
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


    // Callers hold the array instance for the life of the process — a service's getter returns it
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
