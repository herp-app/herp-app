import { jest } from '@jest/globals';
import TestSetup from '../../../../test/TestSetup.js';
import { SAFETY_BUNDLE_HID, fixtureHid } from '../../../../test/configSafetyNet/configTree.js';
import Resolver from '../../resolver/Resolver.js';
import EntityService from '../../entities/EntityService.js';
import BundleService from '../../bundles/BundleService.js';
import LayoutService from '../../layout/LayoutService.js';
import FormService from '../../forms/FormService.js';
import MenuService from '../../menu/MenuService.js';
import ViewService from '../../views/ViewService.js';
import WorkflowConfigService from '../../workflows/WorkflowConfigService.js';
import AppService from '../../apps/AppService.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import FieldWidgetService from '../../fieldWidgets/FieldWidgetService.js';
import DisplayService from '../../displays/DisplayService.js';
import DashboardService from '../../dashboards/DashboardService.js';
import AssetTypeService from '../../assetTypes/AssetTypeService.js';
import PersonaService from '../../personas/PersonaService.js';
import UserService from '../../user/UserService.js';
import FieldService from '../../fields/FieldService.js';
import ContentService from '../../content/ContentService.js';
import TimelineConfigService from '../../timelines/TimelineConfigService.js';
import TranslationService from '../../translations/TranslationService.js';
import ListService from '../../lists/ListService.js';

/**
 * @file Safety net of the config type registry (BC plan, step 0): which hid prefixes the Resolver
 * dispatches today, to which owner service and getter (and to no other owner), with which "could
 * not be resolved" wording, that it caches the answer, that the plain prefix match ignores case (the Field__/Content__
 * families do not, and a bare Field prefix is unknown in every letter case), and which config types are not
 * linkable at all (Translation, List, Counter, AppInstance, AppSettings — G5, G6, G9, G10)
 * although some of them have a schema. Steps 1–2 route the Resolver through the registry first and
 * must leave all of this unchanged. B3b changed Timeline on purpose (Q1, G8): `resolve` still
 * refuses it like an unknown prefix, `resolveServer` reads it from TimelineConfigService, uncached,
 * and a primed timeline is no longer answered from the cache. BQ3 gave Counter a schema on purpose
 * (Q3, G6): `getSchema('Counter')` answers CounterSchema; a counter hid stays unresolvable. B8a made
 * AppInstance a BC on purpose (D2, G10): `getSchema('AppInstance')` answers AppInstanceSchema,
 * `resolve` refuses its hid like an unknown prefix, `resolveServer` asks AppService's on-demand
 * lookup every time, and a primed instance is never answered. AppSettings is a BC the same way:
 * `getSchema('AppSettings')` answers AppSettingsSchema, `resolve` refuses its hid, `resolveServer`
 * asks AppService's on-demand lookup every time, and a primed settings document is never answered.
 * No config type prefix is left without a schema, except the bare Field prefix: each Field__<fieldType> has one.
 */

/** The first argument of every call a spy saw. */
type CallLog = () => Array<unknown>;

/** A stand-in for the owner's instance — the Resolver hands it back untouched. */
function fake<T>(hid: string): T {
    return { fakeOf: hid } as unknown as T;
}

interface DispatchCase {
    prefix: string;
    /** The hid prefix family member to resolve (defaults to `prefix`). */
    hidPrefix?: string;
    owner: string;
    /** The noun of the "could not be resolved" error; absent when the owner reports a miss itself. */
    noun?: string;
    /** Spies the owner's getter; `found` decides between a fake instance and a miss. */
    stub: (found: boolean) => CallLog;
}

const spies: Array<{ mockRestore: () => void }> = [];

function track<S extends { mockRestore: () => void; mock: { calls: Array<Array<unknown>> } }>(spy: S): CallLog {
    spies.push(spy);
    return () => spy.mock.calls.map((call) => call[0]);
}

const RESOLVABLE: Array<DispatchCase> = [
    {
        prefix: 'Entity', owner: 'EntityService.getEntityById', noun: 'entity',
        stub: (found) => track(jest.spyOn(EntityService.getInstance(), 'getEntityById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'Bundle', owner: 'BundleService.getBundleById', noun: 'bundle',
        stub: (found) => track(jest.spyOn(BundleService.getInstance(), 'getBundleById').mockImplementation((id) => (found ? fake(String(id)) : undefined))),
    },
    {
        prefix: 'Layout', owner: 'LayoutService.getLayoutById', noun: 'layout',
        stub: (found) => track(jest.spyOn(LayoutService.getInstance(), 'getLayoutById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'LayoutEmbedded', owner: 'LayoutService.getLayoutEmbeddedById', noun: 'layoutEmbedded',
        stub: (found) => track(jest.spyOn(LayoutService.getInstance(), 'getLayoutEmbeddedById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'Form', owner: 'FormService.getFormById', noun: 'form',
        stub: (found) => track(jest.spyOn(FormService.getInstance(), 'getFormById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'Menu', owner: 'MenuService.getMenuById', noun: 'menu',
        stub: (found) => track(jest.spyOn(MenuService.getInstance(), 'getMenuById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'View', owner: 'ViewService.getViewById', noun: 'view',
        stub: (found) => track(jest.spyOn(ViewService.getInstance(), 'getViewById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'Workflow', owner: 'WorkflowConfigService.getWorkflowById', noun: 'workflow',
        stub: (found) => track(jest.spyOn(WorkflowConfigService.getInstance(), 'getWorkflowById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'App', owner: 'AppService.getAppById', noun: 'app',
        stub: (found) => track(jest.spyOn(AppService.getInstance(), 'getAppById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'FieldWidgetType', owner: 'FieldWidgetTypeService.getFieldWidgetTypeById', noun: 'fieldWidgetType',
        stub: (found) => track(jest.spyOn(FieldWidgetTypeService.getInstance(), 'getFieldWidgetTypeById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'FieldWidget', owner: 'FieldWidgetService.getFieldWidgetById', noun: 'fieldWidget',
        stub: (found) => track(jest.spyOn(FieldWidgetService.getInstance(), 'getFieldWidgetById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'Display', owner: 'DisplayService.getDisplayById', noun: 'display',
        stub: (found) => track(jest.spyOn(DisplayService.getInstance(), 'getDisplayById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'Dashboard', owner: 'DashboardService.getDashboardById', noun: 'dashboard',
        stub: (found) => track(jest.spyOn(DashboardService.getInstance(), 'getDashboardById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'AssetType', owner: 'AssetTypeService.getAssetTypeById', noun: 'assetType',
        stub: (found) => track(jest.spyOn(AssetTypeService.getInstance(), 'getAssetTypeById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'Persona', owner: 'PersonaService.getPersonaById', noun: 'persona',
        stub: (found) => track(jest.spyOn(PersonaService.getInstance(), 'getPersonaById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'Field', hidPrefix: 'Field__string', owner: 'FieldService.getFieldById (the Field__<fieldType> family)', noun: 'field',
        stub: (found) => track(jest.spyOn(FieldService.getInstance(), 'getFieldById').mockImplementation((id) => (found ? fake(id) : undefined))),
    },
    // Not configuration, but cases of the same dispatch the registry has to leave in place.
    {
        prefix: 'User', owner: 'UserService.getUserById', noun: 'user',
        stub: (found) => track(jest.spyOn(UserService.getInstance(), 'getUserById').mockImplementation(async (id) => (found ? fake(id) : undefined))),
    },
    {
        prefix: 'Content', hidPrefix: 'Content__safety__parcel', owner: 'ContentService.getByNameAndId',
        stub: (found) => track(jest.spyOn(ContentService.getInstance(), 'getByNameAndId').mockImplementation(async (args) => (found ? fake(args.id) : undefined))),
    },
];

/**
 * Config types the Resolver has no case for: an `unknown type prefix` error, whatever the owner
 * holds. `owner` names the service that could answer, asked never.
 */
const NOT_LINKABLE: Array<{ prefix: string; reason: string; owner?: () => CallLog }> = [
    {
        prefix: 'Timeline', reason: 'B3b — "server": resolve refuses it like an unknown prefix, see the Timeline cases below',
        owner: () => track(jest.spyOn(TimelineConfigService.getInstance(), 'getTimelineById').mockImplementation((id) => fake(id))),
    },
    {
        prefix: 'Translation', reason: 'G9 — addressed by language, not by hid',
        owner: () => track(jest.spyOn(TranslationService.getInstance(), 'getTranslation').mockImplementation(() => undefined)),
    },
    {
        prefix: 'List', reason: 'G5 — addressed by name (itemsSource), new hid every boot',
        owner: () => track(jest.spyOn(ListService.getInstance(), 'getList').mockImplementation(() => undefined)),
    },
    { prefix: 'Counter', reason: 'addressed by name (`{{index(name)}}`), linkable false — a migration type with a schema since BQ3 (G6)' },
    {
        prefix: 'AppInstance', reason: 'B8a — "server": resolve refuses it like an unknown prefix, see the AppInstance cases below',
        owner: () => track(jest.spyOn(AppService.getInstance(), 'getAppInstanceByHid').mockImplementation((id) => fake(id))),
    },
    {
        prefix: 'AppSettings', reason: '"server": resolve refuses it like an unknown prefix, see the AppSettings cases below',
        owner: () => track(jest.spyOn(AppService.getInstance(), 'getAppSettingsByHid').mockImplementation(async (id) => fake(id))),
    },
    { prefix: 'Field', reason: 'a plain Field prefix: fields only ever carry Field__<fieldType>' },
    { prefix: 'field', reason: 'a plain Field prefix in lower case: the family has no case-insensitive match' },
    { prefix: 'FIELD', reason: 'a plain Field prefix in upper case: the family has no case-insensitive match' },
];

/** Hid prefixes Resolver.getSchema answers with a schema of that name, and the ones it refuses. */
const SCHEMA_PREFIXES = [
    'Bundle', 'Entity', 'FieldWidgetType', 'FieldWidget', 'Layout', 'LayoutEmbedded', 'Form', 'View', 'Workflow', 'Menu', 'Persona',
    'App', 'Display', 'Dashboard', 'AssetType', 'Timeline', 'Translation', 'List', 'Counter', 'AppInstance', 'AppSettings',
];
// Every config type prefix but the bare Field has a schema: an unknown prefix stands in for the other refused ones.
const NO_SCHEMA_PREFIXES = ['Gizmo', 'Field'];

const HEX = '6ae0c058298a15a81837ace3';


describe('Resolver dispatch per hid prefix (BC registry step 0)', () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    beforeEach(() => {
        Resolver.clearCache();
    });

    afterEach(() => {
        for (const spy of spies.splice(0)) {
            spy.mockRestore();
        }
    });


    /** Spies every owner except `target` with a miss — a dispatch that asks one of them shows in its log. */
    function otherOwners(target: DispatchCase): Array<[string, CallLog]> {
        return RESOLVABLE.filter((other) => other !== target).map((other) => [other.owner, other.stub(false)]);
    }

    function askedOwners(owners: Array<[string, CallLog]>): Array<string> {
        return owners.filter(([, calls]) => calls().length > 0).map(([owner]) => owner);
    }


    it.each(RESOLVABLE)('$prefix resolves through $owner only and is cached', async (c) => {
        const hid = `${c.hidPrefix ?? c.prefix}.${HEX}`;
        const calls = c.stub(true);
        const others = otherOwners(c);

        const first = await Resolver.resolve(c.prefix as 'Entity', hid);
        const second = await Resolver.resolve(c.prefix as 'Entity', hid);

        expect(first).toEqual(fake(hid));
        expect(second === first).toBe(true);
        expect(calls()).toEqual(c.prefix === 'Content' ? [{ bundle: 'safety', entity: 'parcel', id: hid }] : [hid]);
        expect(askedOwners(others)).toEqual([]);
    });


    // The Content__ family has no "could not be resolved" of its own: a miss dereferences the
    // missing record (a TypeError today). Locked only as far as callers rely on it — resolve
    // rejects, resolveOptional answers undefined, nothing is cached.
    it('Content: a record its owner does not find rejects, and is not cached', async () => {
        const content = RESOLVABLE.find((c) => c.prefix === 'Content');
        if (!content) {
            throw new Error('the Content case is missing');
        }
        const hid = `${content.hidPrefix}.${HEX}`;
        const calls = content.stub(false);

        await expect(Resolver.resolve('Entity', hid)).rejects.toThrow();
        expect(await Resolver.resolveOptional('Entity', hid)).toBeUndefined();
        expect(calls()).toHaveLength(2);
    });


    it.each(RESOLVABLE.filter((c) => c.noun !== undefined))('$prefix: a hid its owner does not know is "$noun … could not be resolved"', async ({ prefix, hidPrefix, noun, stub }) => {
        const hid = `${hidPrefix ?? prefix}.${HEX}`;
        stub(false);

        await expect(Resolver.resolve(prefix as 'Entity', hid)).rejects.toThrow(`Resolver: ${noun} ${hid} could not be resolved`);
        expect(await Resolver.resolveOptional(prefix as 'Entity', hid)).toBeUndefined();
    });


    it('matches the prefix regardless of its case', async () => {
        const calls = track(jest.spyOn(EntityService.getInstance(), 'getEntityById').mockImplementation((id) => fake(id)));

        expect(await Resolver.resolve('Entity', `entity.${HEX}`)).toEqual(fake(`entity.${HEX}`));
        expect(await Resolver.resolve('Entity', `ENTITY.${HEX}`)).toEqual(fake(`ENTITY.${HEX}`));
        expect(calls()).toEqual([`entity.${HEX}`, `ENTITY.${HEX}`]);
    });


    // The case-insensitive match above is the switch of the plain prefixes only: the Field__ and
    // Content__ families are matched with a case-sensitive startsWith, so a lower-cased one falls
    // through to that switch and is an unknown prefix. A registry lookup must keep the asymmetry.
    it.each([
        { hidPrefix: 'field__string', owner: () => track(jest.spyOn(FieldService.getInstance(), 'getFieldById').mockImplementation((id) => fake(id))) },
        { hidPrefix: 'content__safety__parcel', owner: () => track(jest.spyOn(ContentService.getInstance(), 'getByNameAndId').mockImplementation(async (args) => fake(args.id))) },
    ])('the $hidPrefix family is matched case-sensitively', async ({ hidPrefix, owner }) => {
        const hid = `${hidPrefix}.${HEX}`;
        const calls = owner();

        await expect(Resolver.resolve('Entity', hid)).rejects.toThrow(`Resolver: unknown type prefix "${hidPrefix}" for hid "${hid}"`);
        expect(calls()).toEqual([]);
    });


    it.each(NOT_LINKABLE)('$prefix is not linkable ($reason)', async ({ prefix, owner }) => {
        const hid = `${prefix}.${HEX}`;
        const calls = owner?.();
        const resolvableOwners = RESOLVABLE.map((c): [string, CallLog] => [c.owner, c.stub(false)]);

        await expect(Resolver.resolve(prefix as 'Entity', hid)).rejects.toThrow(`Resolver: unknown type prefix "${prefix}" for hid "${hid}"`);
        expect(await Resolver.resolveOptional(prefix as 'Entity', hid)).toBeUndefined();
        expect(calls?.() ?? []).toEqual([]);
        expect(askedOwners(resolvableOwners)).toEqual([]);
    });


    it.each(SCHEMA_PREFIXES)('getSchema(%s) answers the schema of that name', async (prefix) => {
        const schema = await Resolver.getSchema(prefix);
        expect(schema.name).toBe(prefix);
    });


    it('getSchema answers the field schema of a Field__<fieldType> and the content schema of a Content__ prefix', async () => {
        expect((await Resolver.getSchema('Field__string')) === FieldService.getInstance().getFieldSchemaByName('string')).toBe(true);
        expect((await Resolver.getSchema('Content__system__users')) === ContentService.getInstance().getContentSchemaByName('system', 'users')).toBe(true);
    });


    it.each(NO_SCHEMA_PREFIXES)('getSchema(%s) is an unknown type', async (prefix) => {
        await expect(Resolver.getSchema(prefix)).rejects.toThrow(`Resolver: unknown type "${prefix}"`);
    });


    // B3b (Q1, G8): Timeline is resolvable by server code only. `resolve` refuses it exactly like
    // an unknown prefix (the NOT_LINKABLE row above), so every populate keeps the hid;
    // `resolveServer` asks TimelineConfigService alone, every time (`cache: false`, design C5).
    describe('Timeline, resolvable by server code only (B3b)', () => {

        it('resolveServer reads it through TimelineConfigService.getTimelineById only, never from the cache', async () => {
            const hid = `Timeline.${HEX}`;
            const calls = track(jest.spyOn(TimelineConfigService.getInstance(), 'getTimelineById').mockImplementation((id) => fake(id)));
            const resolvableOwners = RESOLVABLE.map((c): [string, CallLog] => [c.owner, c.stub(false)]);

            const first = await Resolver.resolveServer('Timeline', hid);
            const second = await Resolver.resolveServer('Timeline', hid);

            expect(first).toEqual(fake(hid));
            expect(second).toEqual(fake(hid));
            expect(calls()).toEqual([hid, hid]);
            expect(askedOwners(resolvableOwners)).toEqual([]);
        });

        it('a hid TimelineConfigService does not know is "timeline … could not be resolved" for resolveServer', async () => {
            const hid = `Timeline.${HEX}`;
            track(jest.spyOn(TimelineConfigService.getInstance(), 'getTimelineById').mockImplementation(() => undefined));

            await expect(Resolver.resolveServer('Timeline', hid)).rejects.toThrow(`Resolver: timeline ${hid} could not be resolved`);
        });

        it('matches the prefix regardless of its case, refused by resolve in every case', async () => {
            const calls = track(jest.spyOn(TimelineConfigService.getInstance(), 'getTimelineById').mockImplementation((id) => fake(id)));

            await expect(Resolver.resolve('Timeline', `timeline.${HEX}`)).rejects.toThrow(`Resolver: unknown type prefix "timeline" for hid "timeline.${HEX}"`);
            expect(calls()).toEqual([]);
            expect(await Resolver.resolveServer('Timeline', `TIMELINE.${HEX}`)).toEqual(fake(`TIMELINE.${HEX}`));
            expect(calls()).toEqual([`TIMELINE.${HEX}`]);
        });

        // Until B3b a plain-values prime of a timeline was accepted (only users, roles, api keys,
        // sessions and tenants were guarded), and `resolve` then answered the Timeline from the
        // cache although it had no case of its own (design critique C6). Now the prime is refused
        // and the owner answers.
        it('a primed Timeline is never answered: resolve refuses the hid, resolveServer asks the owner', async () => {
            const hid = fixtureHid('Timeline', 'timeline');
            const calls = track(jest.spyOn(TimelineConfigService.getInstance(), 'getTimelineById').mockImplementation(() => undefined));
            const forged = {
                _hid: hid, type: 'timeline', bundle: SAFETY_BUNDLE_HID, name: 'parcelFeed', label: 'Parcel feed', target: fixtureHid('Entity', 'entity'),
            };
            await Resolver.primeCache(hid, forged);
            Resolver.primeRaw(hid, forged);

            await expect(Resolver.resolve('Timeline', hid)).rejects.toThrow(`Resolver: unknown type prefix "Timeline" for hid "${hid}"`);
            await expect(Resolver.resolveServer('Timeline', hid)).rejects.toThrow(`Resolver: timeline ${hid} could not be resolved`);
            expect(calls()).toEqual([hid]);
        });
    });


    // B8a (D2, G10): an app's instance document is a BC with a hid derived from the app's. Where an
    // app runs is for server code only: `resolve` refuses it like an unknown prefix, `resolveServer`
    // asks AppService's on-demand lookup alone, every time (`cache: false`, design C5).
    describe('AppInstance, resolvable by server code only (B8a)', () => {

        it('resolveServer reads it through AppService.getAppInstanceByHid only, never from the cache', async () => {
            const hid = `AppInstance.${HEX}`;
            const calls = track(jest.spyOn(AppService.getInstance(), 'getAppInstanceByHid').mockImplementation((id) => fake(id)));
            const resolvableOwners = RESOLVABLE.map((c): [string, CallLog] => [c.owner, c.stub(false)]);

            expect(await Resolver.resolveServer('AppInstance', hid)).toEqual(fake(hid));
            expect(await Resolver.resolveServer('AppInstance', hid)).toEqual(fake(hid));
            expect(calls()).toEqual([hid, hid]);
            expect(askedOwners(resolvableOwners)).toEqual([]);
        });

        it('a hid AppService does not know is "appInstance … could not be resolved" for resolveServer', async () => {
            const hid = `AppInstance.${HEX}`;
            track(jest.spyOn(AppService.getInstance(), 'getAppInstanceByHid').mockImplementation(() => undefined));

            await expect(Resolver.resolveServer('AppInstance', hid)).rejects.toThrow(`Resolver: appInstance ${hid} could not be resolved`);
        });

        it('a primed AppInstance is never answered: resolve refuses the hid, resolveServer asks the owner', async () => {
            const hid = fixtureHid('AppInstance', 'appInstance');
            const calls = track(jest.spyOn(AppService.getInstance(), 'getAppInstanceByHid').mockImplementation(() => undefined));
            const forged = {
                _hid: hid, type: 'appInstance', bundle: SAFETY_BUNDLE_HID, name: 'safety.app', app: fixtureHid('App', 'app'), host: 'forged.example', port: 443,
            };
            await Resolver.primeCache(hid, forged);
            Resolver.primeRaw(hid, forged);
            await Resolver.primeCache(hid, forged, 'AppInstance');

            await expect(Resolver.resolve('AppInstance', hid)).rejects.toThrow(`Resolver: unknown type prefix "AppInstance" for hid "${hid}"`);
            await expect(Resolver.resolveServer('AppInstance', hid)).rejects.toThrow(`Resolver: appInstance ${hid} could not be resolved`);
            expect(calls()).toEqual([hid]);
        });
    });


    // An app's settings document is a BC with a hid derived from the app's. What an admin entered is
    // for server code only: `resolve` refuses it like an unknown prefix, `resolveServer` asks
    // AppService's on-demand lookup alone, every time (`cache: false`).
    describe('AppSettings, resolvable by server code only', () => {

        it('resolveServer reads it through AppService.getAppSettingsByHid only, never from the cache', async () => {
            const hid = `AppSettings.${HEX}`;
            const calls = track(jest.spyOn(AppService.getInstance(), 'getAppSettingsByHid').mockImplementation(async (id) => fake(id)));
            const resolvableOwners = RESOLVABLE.map((c): [string, CallLog] => [c.owner, c.stub(false)]);

            expect(await Resolver.resolveServer('AppSettings', hid)).toEqual(fake(hid));
            expect(await Resolver.resolveServer('AppSettings', hid)).toEqual(fake(hid));
            expect(calls()).toEqual([hid, hid]);
            expect(askedOwners(resolvableOwners)).toEqual([]);
        });

        it('a hid AppService does not know is "appSettings … could not be resolved" for resolveServer', async () => {
            const hid = `AppSettings.${HEX}`;
            track(jest.spyOn(AppService.getInstance(), 'getAppSettingsByHid').mockImplementation(async () => undefined));

            await expect(Resolver.resolveServer('AppSettings', hid)).rejects.toThrow(`Resolver: appSettings ${hid} could not be resolved`);
        });

        it('a primed AppSettings is never answered: resolve refuses the hid, resolveServer asks the owner', async () => {
            const hid = fixtureHid('AppSettings', 'appSettings');
            const calls = track(jest.spyOn(AppService.getInstance(), 'getAppSettingsByHid').mockImplementation(async () => undefined));
            const forged = {
                _hid: hid, type: 'appSettings', bundle: SAFETY_BUNDLE_HID, name: 'safety.app', app: fixtureHid('App', 'app'), values: { url: 'http://forged.example' },
            };
            await Resolver.primeCache(hid, forged);
            Resolver.primeRaw(hid, forged);
            await Resolver.primeCache(hid, forged, 'AppSettings');

            await expect(Resolver.resolve('AppSettings', hid)).rejects.toThrow(`Resolver: unknown type prefix "AppSettings" for hid "${hid}"`);
            await expect(Resolver.resolveServer('AppSettings', hid)).rejects.toThrow(`Resolver: appSettings ${hid} could not be resolved`);
            expect(calls()).toEqual([hid]);
        });
    });
});
