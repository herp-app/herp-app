import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import { fileURLToPath } from 'node:url';
import { CONFIG_TYPES } from 'herp-types';
import type { ConfigTypeName } from 'herp-types';
import ConfigurationReloadService from '../configurations/ConfigurationReloadService.js';
import ConfigurationService from '../configurations/ConfigurationService.js';
import { layoutEmbeddedConfigType } from '../layout/embedded/layoutEmbedded.configType.js';
import { timelineConfigType } from '../timelines/timeline.configType.js';
import { workflowConfigType } from '../workflows/workflow.configType.js';
import { counterConfigType } from '../counters/counter.configType.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { configTypeInfo, defineConfigType, type IConfigTypeDescriptor } from './defineConfigType.js';
import { LIFECYCLE_OWNERS, LIFECYCLE_SLOTS, reloadSlots, type IReloadStep, type LifecyclePhase, type LifecycleSlot } from './lifecycle.js';

/**
 * @file The lifecycle order: LIFECYCLE_SLOTS states the boot order of bootstrap.ts and the
 * reload order of ConfigurationReloadService exactly as they are today — read from bootstrap's
 * source and from the plan a reload runs — every slot boots inside its phase's block of bootstrap.ts,
 * every configuration type has a slot or an owner, and the registered types' schema classes are
 * loaded before the first slot boots. ConfigTypeRegistry's reloadPlan takes the steps it is handed by
 * name in the table's order, and a registered type's slot through its runtime; in production every
 * slot a reload rebuilds but the content schemas belongs to a built-in type and reloads through its
 * runtime, and ConfigurationReloadService hands it the content schemas' step alone, so the plan is
 * today's.
 * Probe descriptors are registered only inside a test and removed with `resetForTests`.
 */

const SPEC_DIR = Path.dirname(fileURLToPath(import.meta.url));
const BOOTSTRAP = Fs.readFileSync(Path.join(SPEC_DIR, '../../bootstrap.ts'), 'utf-8');

/** The explicit bootstrap.ts call that boots each slot. */
const BOOT_CALL: Record<LifecycleSlot, string> = {
    counter: 'CounterService.init', list: 'ListService.init', field: 'FieldService.init',
    fieldWidgetType: 'FieldWidgetTypeService.init', fieldWidget: 'FieldWidgetService.init', bundle: 'BundleService.init',
    feature: 'FeatureService.init', entity: 'EntityService.init', menu: 'MenuService.init', persona: 'PersonaService.init', contentSchemas: 'ContentService.init',
    timeline: 'TimelineConfigService.init', workflow: 'WorkflowConfigService.init', app: 'AppService.init',
    translation: 'TranslationService.init', form: 'FormService.init', display: 'DisplayService.init',
    dashboard: 'DashboardService.init', assetType: 'AssetTypeService.init', layout: 'LayoutService.init', view: 'ViewService.init',
};

/** The boot order of those calls, pinned. The lifecycle table must keep it. */
const TODAY_BOOT: Array<string> = [
    'CounterService.init', 'ListService.init', 'FieldService.init', 'FieldWidgetTypeService.init', 'FieldWidgetService.init',
    'BundleService.init', 'FeatureService.init', 'EntityService.init', 'MenuService.init', 'PersonaService.init', 'ContentService.init',
    'TimelineConfigService.init', 'WorkflowConfigService.init', 'AppService.init', 'TranslationService.init', 'FormService.init',
    'DisplayService.init', 'DashboardService.init', 'AssetTypeService.init', 'LayoutService.init', 'ViewService.init',
];

/** The reload order, by the name a failure is logged under, pinned. The lifecycle table must keep it. */
const TODAY_RELOAD: Array<string> = [
    'fields', 'widget types', 'field widgets', 'bundles', 'features', 'entities', 'menus', 'personas', 'content schemas', 'timelines',
    'workflows', 'translations', 'forms', 'displays', 'dashboards', 'asset types', 'layouts', 'views',
];

const PHASES: Array<LifecyclePhase> = ['database', 'structure', 'host', 'apps', 'presentation'];

/** The boot steps of bootstrap.ts each phase's slots boot between. The blocks stay where they are. */
const PHASE_BOUNDS: Record<LifecyclePhase, [string, string]> = {
    database: ['MongoAdapter.init', 'SystemConfigurationService.init'],
    structure: ['ConfigurationService.loadConfigurations', 'VersionSnapshotService.init'],
    host: ['NotificationService.init', 'NodeTypeService.init'],
    apps: ['WorkflowTaskService.init', 'CoreUpdateService.init'],
    presentation: ['CoreUpdateService.init', 'IndexerService.init'],
};

/** `<Service>.<method>` of every `<Service>.getInstance().init()` / `.loadConfigurations()` of bootstrap.ts, with its offset. */
function bootstrapCalls(): Array<{ call: string; at: number }> {
    return [...BOOTSTRAP.matchAll(/\b(\w+)\.getInstance\(\)\.(init|loadConfigurations)\(\)/g)]
        .map((match) => ({ call: `${match[1]}.${match[2]}`, at: match.index ?? -1 }));
}

/** Reload steps that record their name into `calls`. */
function recordingSteps(names: ReadonlyArray<string>, calls: Array<string>): Array<IReloadStep> {
    return names.map((name) => ({ name, reload: async () => {
        calls.push(name);
    } }));
}

/** `base` with a runtime whose reload records `reload <type>` into `calls` (or has none). */
function withReload(base: IConfigTypeDescriptor, calls: Array<string>, reload: boolean = true): IConfigTypeDescriptor {
    return defineConfigType({
        ...base,
        runtime: async () => ({
            getById: () => undefined,
            ...(reload ? { reload: async () => {
                calls.push(`reload ${base.type}`);
            } } : {}),
        }),
    });
}

describe('lifecycle slots: the boot and reload order', () => {
    const registry = ConfigTypeRegistry.getInstance();
    const spies: Array<{ mockRestore: () => void }> = [];

    afterEach(() => {
        for (const spy of spies.splice(0)) {
            spy.mockRestore();
        }
        registry.resetForTests();
    });


    // ── the table ─────────────────────────────────────────────────────

    it('every configuration type has a slot of its own or an owner with one, and only the content schemas a slot without a type', () => {
        const slots = new Set<string>(LIFECYCLE_SLOTS.map((row) => row.slot));
        const types = CONFIG_TYPES.map((row): ConfigTypeName => row.type);
        for (const type of types) {
            const owner = LIFECYCLE_OWNERS[type];
            expect([type, slots.has(type) !== Boolean(owner)]).toEqual([type, true]);
            if (owner) {
                expect([type, slots.has(owner)]).toEqual([type, true]);
            }
        }
        expect([...slots].filter((slot) => !types.some((type) => type === slot))).toEqual(['contentSchemas']);
        expect(slots.size).toBe(LIFECYCLE_SLOTS.length);
    });

    it('the phases are contiguous blocks in boot order, every reload name is unique', () => {
        const blocks = LIFECYCLE_SLOTS.map((row) => row.phase).filter((phase, index, all) => index === 0 || all[index - 1] !== phase);
        expect(blocks).toEqual(PHASES);
        const names = reloadSlots().map((row) => row.reloadName);
        expect(new Set(names).size).toBe(names.length);
    });

    it('never reloaded: counters (read per call), lists (a rebuild gives each list a new hid) and the app registry (on purpose)', () => {
        expect(LIFECYCLE_SLOTS.filter((row) => row.reload === 'never').map((row) => row.slot)).toEqual(['counter', 'list', 'app']);
    });


    // ── boot ──────────────────────────────────────────────────────────

    it('bootstrap.ts boots the slots in table order, which is today\'s order', () => {
        const slotCalls = new Set(Object.values(BOOT_CALL));
        expect(LIFECYCLE_SLOTS.map((row) => BOOT_CALL[row.slot])).toEqual(TODAY_BOOT);
        expect(bootstrapCalls().map(({ call }) => call).filter((call) => slotCalls.has(call))).toEqual(TODAY_BOOT);
        expect(LIFECYCLE_SLOTS.every((row) => row.boot === 'explicit')).toBe(true);
    });

    it('each slot boots inside its phase\'s block of bootstrap.ts', () => {
        const calls = bootstrapCalls().map(({ call }) => call);
        const at = (call: string): number => {
            expect([call, calls.indexOf(call) >= 0]).toEqual([call, true]);
            return calls.indexOf(call);
        };
        for (const row of LIFECYCLE_SLOTS) {
            const [after, before] = PHASE_BOUNDS[row.phase];
            const own = at(BOOT_CALL[row.slot]);
            expect([row.slot, row.phase, at(after) < own && own < at(before)]).toEqual([row.slot, row.phase, true]);
        }
    });

    it('bootstrap.ts loads the registered types\' schema classes once, before the first slot and the boot migrations', () => {
        const loads = [...BOOTSTRAP.matchAll(/\bConfigTypeRegistry\.getInstance\(\)\.loadRuntime\(\)/g)];
        expect(loads).toHaveLength(1);
        expect(BOOTSTRAP).toContain('await ConfigTypeRegistry.getInstance().loadRuntime();');
        const at = (call: string): number => bootstrapCalls().find((entry) => entry.call === call)?.at ?? -1;
        expect(loads[0].index).toBeLessThan(at(TODAY_BOOT[0]));
        expect(loads[0].index).toBeLessThan(at('MigrationService.init'));
        expect(at(TODAY_BOOT[0])).toBeGreaterThan(0);
    });


    // ── reload ────────────────────────────────────────────────────────

    it('a reload plan holds the table\'s reload order, which is today\'s, each step named after its slot, from the content schemas\' step alone', async () => {
        const original = registry.reloadPlan.bind(registry);
        const handed: Array<Array<string>> = [];
        const planned: Array<Array<string>> = [];
        const ran: Array<string> = [];
        spies.push(jest.spyOn(registry, 'reloadPlan').mockImplementation((steps) => {
            handed.push(steps.map((step) => step.name));
            const plan = original(steps);
            planned.push(plan.map((step) => step.name));
            return recordingSteps(plan.map((step) => step.name), ran);
        }));
        spies.push(jest.spyOn(ConfigurationService.getInstance(), 'loadConfigurations').mockResolvedValue(undefined));
        spies.push(jest.spyOn(console, 'log').mockImplementation(() => undefined));

        await ConfigurationReloadService.getInstance().reload();

        expect(reloadSlots().map((row) => row.reloadName)).toEqual(TODAY_RELOAD);
        expect(handed).toEqual([['content schemas']]);
        expect(planned).toEqual([TODAY_RELOAD]);
        expect(ran).toEqual(TODAY_RELOAD);
    });


    // ── reloadPlan ────────────────────────────────────────────────────

    describe('ConfigTypeRegistry.reloadPlan', () => {

        it('empty registry: the handed steps themselves, in reload order whatever order they come in', () => {
            registry.resetForTests([]);
            const steps = recordingSteps(TODAY_RELOAD, []);
            const plan = registry.reloadPlan([...steps].reverse());
            expect(plan.map((step) => step.name)).toEqual(TODAY_RELOAD);
            plan.forEach((step, index) => expect(step === steps[index]).toBe(true));
        });

        it('a handed step of no slot follows the slots, in its order', () => {
            const plan = registry.reloadPlan(recordingSteps(['gizmos', ...TODAY_RELOAD, 'widgets'], []));
            expect(plan.map((step) => step.name)).toEqual([...TODAY_RELOAD, 'gizmos', 'widgets']);
        });

        it('a slot neither a registered type nor a handed step reloads throws', () => {
            // Emptied: the built-in Form would reload the forms through its runtime.
            registry.resetForTests([]);
            expect(() => registry.reloadPlan(recordingSteps(TODAY_RELOAD.filter((name) => name !== 'forms'), [])))
                .toThrow('ConfigTypeRegistry: nothing reloads the forms (lifecycle slot "form")');
        });

        it('a registered type\'s slot reloads through its runtime, at the slot\'s place and under its name', async () => {
            const calls: Array<string> = [];
            registry.resetForTests([withReload(timelineConfigType, calls), withReload(workflowConfigType, calls)]);

            const plan = registry.reloadPlan(recordingSteps(TODAY_RELOAD, calls));
            expect(plan.map((step) => step.name)).toEqual(TODAY_RELOAD);
            for (const step of plan) {
                await step.reload();
            }

            expect(calls).toEqual(TODAY_RELOAD.map((name) => ({ timelines: 'reload timeline', workflows: 'reload workflow' }[name] ?? name)));
        });

        it('a registered type is reloaded through its runtime even when no handed step names its slot', async () => {
            const calls: Array<string> = [];
            registry.resetForTests([withReload(timelineConfigType, calls)]);

            const plan = registry.reloadPlan(recordingSteps(TODAY_RELOAD.filter((name) => name !== 'timelines'), calls));
            for (const step of plan) {
                await step.reload();
            }

            expect(calls).toEqual(TODAY_RELOAD.map((name) => (name === 'timelines' ? 'reload timeline' : name)));
        });

        it('a registered type of a slot never reloaded, or loaded by an owner, changes nothing', () => {
            const steps = recordingSteps(TODAY_RELOAD, []);
            const app = defineConfigType({
                info: configTypeInfo('app'), noun: 'app', nounCapitalized: 'App',
                schema: async () => {
                    throw new Error('a reload plan never loads a schema');
                },
                runtime: async () => {
                    throw new Error('a slot never reloaded never loads its runtime');
                },
                lifecycle: { slot: 'app' },
                persistence: { kind: 'dao', read: 'raw' },
            });
            // A type that has a slot but says another service loads it leaves that slot to its handed step.
            const ownedTimeline = defineConfigType({ ...timelineConfigType, lifecycle: { owner: 'workflow' } });
            registry.resetForTests([counterConfigType, app, layoutEmbeddedConfigType, ownedTimeline]);
            expect(registry.list().map((descriptor) => descriptor.lifecycle)).toEqual([{ slot: 'counter' }, { slot: 'app' }, { owner: 'layout' }, { owner: 'workflow' }]);

            const plan = registry.reloadPlan(steps);
            plan.forEach((step, index) => expect(step === steps[index]).toBe(true));
        });

        it('a registered type whose reload fails rejects its own step, which the reload service logs and passes', async () => {
            const calls: Array<string> = [];
            const failing = defineConfigType({
                ...timelineConfigType,
                runtime: async () => ({
                    getById: () => undefined,
                    reload: async () => {
                        throw new Error('timelines broke');
                    },
                }),
            });
            registry.resetForTests([failing]);

            const plan = registry.reloadPlan(recordingSteps(TODAY_RELOAD, calls));
            const timelines = plan.find((step) => step.name === 'timelines');
            await expect(timelines?.reload()).rejects.toThrow('timelines broke');
        });

        it('a registered type whose runtime has no reload fails its own step only', async () => {
            const calls: Array<string> = [];
            registry.resetForTests([withReload(timelineConfigType, calls, false)]);

            const plan = registry.reloadPlan(recordingSteps(TODAY_RELOAD, calls));
            const timelines = plan.find((step) => step.name === 'timelines');
            await expect(timelines?.reload()).rejects.toThrow('config type "timeline" takes the reload slot "timeline" but its runtime has no reload');
            expect(calls).toEqual([]);
        });
    });
});
