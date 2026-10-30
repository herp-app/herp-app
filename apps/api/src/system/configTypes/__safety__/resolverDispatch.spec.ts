import { jest } from '@jest/globals';
import TestSetup from '../../../../test/TestSetup.js';
import { SAFETY_BUNDLE_HID, fixtureHid } from '../../../../test/configSafetyNet/configTree.js';
import Resolver from '../../resolver/Resolver.js';
import type BaseCollection from '../../fields/BaseCollection.js';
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
 * families do not), and which config types are not
 * linkable at all (Timeline, Translation, List, Counter, AppInstance, AppSettings — G5, G6, G8–G10)
 * although some of them have a schema. Steps 1–2 route the Resolver through the registry first and
 * must leave all of this unchanged; B3b's Timeline change has to update this spec on purpose.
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
        prefix: 'Timeline', reason: 'G8 — 17 his layout slots reference one; TimelineConfigService could answer',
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
    { prefix: 'Counter', reason: 'G6 — addressed by name, no schema' },
    { prefix: 'AppInstance', reason: 'G10 — no hid on the document' },
    { prefix: 'AppSettings', reason: 'G10 — no hid on the document' },
    { prefix: 'Field', reason: 'a plain Field prefix: fields only ever carry Field__<fieldType>' },
];

/** Hid prefixes Resolver.getSchema answers with a schema of that name, and the ones it refuses. */
const SCHEMA_PREFIXES = [
    'Bundle', 'Entity', 'FieldWidgetType', 'FieldWidget', 'Layout', 'LayoutEmbedded', 'Form', 'View', 'Workflow', 'Menu', 'Persona',
    'App', 'Display', 'Dashboard', 'AssetType', 'Timeline', 'Translation', 'List',
];
const NO_SCHEMA_PREFIXES = ['Counter', 'AppInstance', 'AppSettings'];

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


    // Today a plain-values prime of a config type is accepted (only users, roles, api keys,
    // sessions and tenants are guarded) — and then `resolve` answers a Timeline from the cache
    // although it has no case of its own. B3b ("server" linkable, design critique C6) closes this
    // on purpose, and has to change this expectation with it.
    it('a primed Timeline is answered from the cache although Timeline has no resolver case', async () => {
        const hid = fixtureHid('Timeline', 'timeline');
        await Resolver.primeCache(hid, {
            _hid: hid, type: 'timeline', bundle: SAFETY_BUNDLE_HID, name: 'parcelFeed', label: 'Parcel feed', target: fixtureHid('Entity', 'entity'),
        });

        const timeline: BaseCollection = await Resolver.resolve('Timeline' as 'Entity', hid);
        expect(timeline.schema.name).toBe('Timeline');
        expect(timeline.values.name).toBe('parcelFeed');
    });
});
