import { jest } from '@jest/globals';
import { hidHex } from 'herp-types';
import TestSetup from '../../../test/TestSetup.js';
import { SAFETY_BUNDLE_HID, fixtureHid } from '../../../test/configSafetyNet/configTree.js';
import { timelineDescriptor, viewDescriptor } from '../../../test/configTypes/legacyDescriptors.js';
import { resolutionProbe, type IResolutionProbe } from '../../../test/configTypes/probeDescriptors.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import type { IConfigTypeDescriptor } from '../configTypes/defineConfigType.js';
import type BaseCollection from '../fields/BaseCollection.js';
import type { IValues } from '../fields/BaseCollection.js';
import Schema from '../schemas/Schema.js';
import SchemaService from '../schemas/SchemaService.js';
import { ValidationMode } from '../schemas/ISchema.js';
import { populateByLevel } from '../schemas/SchemaUtils.js';
import ViewService from '../views/ViewService.js';
import AppService from '../apps/AppService.js';
import type App from '../apps/model/App.js';
import AppSchema from '../apps/model/AppSchema.js';
import { AppInstance } from '../apps/model/AppInstanceSchema.js';
import { appOwnedHid } from '../apps/model/appOwnedHid.js';
import Resolver from './Resolver.js';

/**
 * @file The Resolver with config types registered in ConfigTypeRegistry (BC plan step 2, B2b),
 * proven with probe descriptors registered inside a test and removed with `resetForTests`: a
 * registered resolvable type is resolved through its runtime alone (in any letter case, as the
 * Resolver has always matched), a miss names the descriptor's resolver noun, `cache: false` reads
 * the owner every time and primes nothing; a `"server"` type is refused by `resolve` exactly like
 * an unknown prefix — so `resolveOptional`, `BaseCollection.resolve` and populate keep the hid —
 * and admitted only by `resolveServer`, its plain-value primes refused; a registered type that is
 * not linkable is an unknown prefix, even one its owner holds. The built-in types' dispatch is the
 * safety net's (`__safety__/resolverDispatch.spec.ts`). The built-in AppInstance (B8a) end to end over the real
 * AppService: resolveServer answers the live instance of a loaded app, every time anew, resolve
 * refuses it, and no forged prime stands in for it. An id without a dot is read as its whole type,
 * by the server gate and for a primed value too (BH: `typeOfHidOrType`, as `split('.')[0]` did).
 */

const TIMELINE = fixtureHid('Timeline', 'timeline');
const OTHER_TIMELINE = fixtureHid('Timeline', 'timelineSibling');
const VIEW = fixtureHid('View', 'viewDoc');
const ENTITY = fixtureHid('Entity', 'entity');

const TIMELINE_VALUES: IValues = {
    _hid: TIMELINE, type: 'timeline', bundle: SAFETY_BUNDLE_HID, name: 'parcelFeed', label: 'Parcel feed', target: ENTITY,
};

/** The stored document as the owner would answer it: built through the registered schema. */
function stored(values: IValues): BaseCollection {
    const schema = SchemaService.getInstance().getSchemaGeneric(String(values.type));
    if (!schema) {
        throw new Error(`no schema for ${String(values.type)}`);
    }
    return schema.build(values, undefined, { validationMode: ValidationMode.read });
}

/** A stand-in for the owner's instance — the Resolver hands it back untouched. */
function fake<T = BaseCollection>(hid: string): T {
    return { fakeOf: hid } as unknown as T;
}

describe('Resolver with registered config types (B2b)', () => {

    const test = new TestSetup();
    const registry = ConfigTypeRegistry.getInstance();
    const spies: Array<{ mockRestore: () => void }> = [];

    /** Register one probe beside `beside`, their schemas loaded; `getById` answers the timeline fixture by default. */
    async function register(
        base: IConfigTypeDescriptor,
        probe: Partial<IResolutionProbe> & Pick<IResolutionProbe, 'linkable'>,
        beside: ReadonlyArray<IConfigTypeDescriptor> = [],
    ): Promise<void> {
        registry.resetForTests([resolutionProbe(base, probe), ...beside]);
        await registry.loadRuntime();
    }

    function lookup(answer: (hid: string) => BaseCollection | undefined) {
        return jest.fn((hid: string) => answer(hid));
    }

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
        registry.resetForTests();
        Resolver.clearCache();
        for (const spy of spies.splice(0)) {
            spy.mockRestore();
        }
    });


    describe('linkable true', () => {

        it('resolves through the registered runtime alone, and caches the answer', async () => {
            const getById = lookup((hid) => fake(hid));
            const legacy = jest.spyOn(ViewService.getInstance(), 'getViewById');
            spies.push(legacy);
            await register(viewDescriptor, { linkable: true, getById });

            const first = await Resolver.resolve('View', VIEW);
            const second = await Resolver.resolve('View', VIEW);

            expect(first).toEqual(fake(VIEW));
            expect(second === first).toBe(true);
            expect(getById.mock.calls).toEqual([[VIEW]]);
            expect(legacy).not.toHaveBeenCalled();
        });

        it('matches a registered prefix in any letter case, and hands the hid on as given', async () => {
            const getById = lookup((hid) => fake(hid));
            await register(viewDescriptor, { linkable: true, getById });
            const lower = `view.${hidHex(VIEW)}`;
            const upper = `VIEW.${hidHex(VIEW)}`;

            expect(await Resolver.resolve('View', lower)).toEqual(fake(lower));
            expect(await Resolver.resolve('View', upper)).toEqual(fake(upper));
            expect(getById.mock.calls).toEqual([[lower], [upper]]);
        });

        it('a hid the owner does not know is "<type> … could not be resolved", and is not cached', async () => {
            const getById = lookup(() => undefined);
            await register(viewDescriptor, { linkable: true, getById });

            await expect(Resolver.resolve('View', VIEW)).rejects.toThrow(`Resolver: view ${VIEW} could not be resolved`);
            expect(await Resolver.resolveOptional('View', VIEW)).toBeUndefined();
            expect(getById).toHaveBeenCalledTimes(2);
        });

        it('names the descriptor\'s resolver noun in that error', async () => {
            await register(timelineDescriptor, { linkable: true, resolverNoun: 'feed', getById: lookup(() => undefined) });

            await expect(Resolver.resolve('BaseCollection', TIMELINE)).rejects.toThrow(`Resolver: feed ${TIMELINE} could not be resolved`);
        });

        it('builds a primed plain value through the registered schema (no runtime asked), as for every cached type', async () => {
            const getById = lookup(() => undefined);
            await register(timelineDescriptor, { linkable: true, getById });

            await Resolver.primeCache(TIMELINE, TIMELINE_VALUES);
            const timeline = await Resolver.resolve('BaseCollection', TIMELINE);

            expect(timeline.schema === SchemaService.getInstance().getSchema('timeline')).toBe(true);
            expect(timeline.values.name).toBe('parcelFeed');
            expect(getById).not.toHaveBeenCalled();
        });

        it('reads an id without a dot as its whole type, also for a primed value (BH)', async () => {
            const getById = lookup(() => undefined);
            await register(timelineDescriptor, { linkable: true, getById });

            Resolver.primeRaw('Timeline', TIMELINE_VALUES);
            expect((await Resolver.resolve('BaseCollection', 'Timeline')).values.name).toBe('parcelFeed');
            Resolver.clearCache();
            await Resolver.primeCache('Timeline', TIMELINE_VALUES);
            expect((await Resolver.resolve('BaseCollection', 'Timeline')).values.name).toBe('parcelFeed');
            Resolver.clearCache();
            await expect(Resolver.resolve('BaseCollection', 'Timeline')).rejects.toThrow('Resolver: timeline Timeline could not be resolved');
            expect(getById.mock.calls).toEqual([['Timeline']]);
        });

        it('populate puts the resolved document into the output', async () => {
            await register(timelineDescriptor, { linkable: true, getById: lookup((hid) => (hid === TIMELINE ? stored(TIMELINE_VALUES) : undefined)) });

            const output = await populateByLevel({ maxLevel: 1, data: holderOf(TIMELINE) });

            expect(output.feed).toMatchObject({ _hid: TIMELINE, name: 'parcelFeed' });
        });
    });


    describe('cache', () => {

        it('cache false: every resolve reads the owner, nothing is kept', async () => {
            const getById = lookup((hid) => fake(hid));
            await register(timelineDescriptor, { linkable: true, cache: false, getById });

            const first = await Resolver.resolve('BaseCollection', TIMELINE);
            const second = await Resolver.resolve('BaseCollection', TIMELINE);

            expect(first).toEqual(fake(TIMELINE));
            expect(second === first).toBe(false);
            expect(getById).toHaveBeenCalledTimes(2);
        });

        it('cache false: neither a built instance nor plain values are primed', async () => {
            const getById = lookup((hid) => fake(hid));
            await register(timelineDescriptor, { linkable: true, cache: false, getById });

            await Resolver.primeCache(TIMELINE, stored(TIMELINE_VALUES));
            Resolver.primeRaw(OTHER_TIMELINE, { ...TIMELINE_VALUES, _hid: OTHER_TIMELINE });

            expect(await Resolver.resolve('BaseCollection', TIMELINE)).toEqual(fake(TIMELINE));
            expect(await Resolver.resolve('BaseCollection', OTHER_TIMELINE)).toEqual(fake(OTHER_TIMELINE));
            expect(getById.mock.calls).toEqual([[TIMELINE], [OTHER_TIMELINE]]);
        });

        it('cache false holds for a hid in any letter case, as the type is matched', async () => {
            const getById = lookup((hid) => fake(hid));
            await register(timelineDescriptor, { linkable: true, cache: false, getById });
            const lower = `timeline.${hidHex(TIMELINE)}`;

            await Resolver.primeCache(lower, stored(TIMELINE_VALUES));
            await Resolver.resolve('BaseCollection', lower);
            await Resolver.resolve('BaseCollection', lower);

            expect(getById.mock.calls).toEqual([[lower], [lower]]);
        });

        it('cache true: a built instance primed by server code is answered from the cache', async () => {
            const getById = lookup((hid) => fake(hid));
            await register(timelineDescriptor, { linkable: true, cache: true, getById });
            const primed = stored(TIMELINE_VALUES);

            await Resolver.primeCache(TIMELINE, primed);

            expect(await Resolver.resolve('BaseCollection', TIMELINE)).toBe(primed);
            expect(getById).not.toHaveBeenCalled();
        });
    });


    describe('linkable "server"', () => {

        it('resolve refuses it exactly like an unknown prefix, in any letter case, without asking the owner', async () => {
            const getById = lookup((hid) => fake(hid));
            await register(timelineDescriptor, { linkable: 'server', getById });
            const lower = `timeline.${hidHex(TIMELINE)}`;

            await expect(Resolver.resolve('BaseCollection', TIMELINE)).rejects.toThrow(`Resolver: unknown type prefix "Timeline" for hid "${TIMELINE}"`);
            await expect(Resolver.resolve('BaseCollection', lower)).rejects.toThrow(`Resolver: unknown type prefix "timeline" for hid "${lower}"`);
            expect(await Resolver.resolveOptional('BaseCollection', TIMELINE)).toBeUndefined();
            expect(getById).not.toHaveBeenCalled();
        });

        it('reads an id without a dot as its whole type: resolve refuses a bare "Timeline", resolveServer reads it (BH)', async () => {
            const getById = lookup((hid) => fake(hid));
            await register(timelineDescriptor, { linkable: 'server', getById });

            await expect(Resolver.resolve('BaseCollection', 'Timeline')).rejects.toThrow('Resolver: unknown type prefix "Timeline" for hid "Timeline"');
            expect(await Resolver.resolveOptional('BaseCollection', 'timeline')).toBeUndefined();
            expect(getById).not.toHaveBeenCalled();
            expect(await Resolver.resolveServer('BaseCollection', 'Timeline')).toEqual(fake('Timeline'));
            expect(getById.mock.calls).toEqual([['Timeline']]);
        });

        it('the refusal is the unknown-prefix error character for character', async () => {
            await register(timelineDescriptor, { linkable: 'server', getById: lookup((hid) => fake(hid)) });
            const refused = await messageOf(Resolver.resolve('BaseCollection', TIMELINE));
            registry.resetForTests();
            const unknown = await messageOf(Resolver.resolve('BaseCollection', TIMELINE));

            expect(refused).toBe(unknown);
            expect(refused).toBe(`Resolver: unknown type prefix "Timeline" for hid "${TIMELINE}"`);
        });

        it('resolveServer is the way in: it reads the owner, and resolve still refuses what it cached', async () => {
            const getById = lookup((hid) => (hid === TIMELINE ? fake(hid) : undefined));
            await register(timelineDescriptor, { linkable: 'server', cache: true, getById });

            const first = await Resolver.resolveServer('BaseCollection', TIMELINE);
            const second = await Resolver.resolveServer('BaseCollection', TIMELINE);

            expect(first).toEqual(fake(TIMELINE));
            expect(second === first).toBe(true);
            expect(getById).toHaveBeenCalledTimes(1);
            await expect(Resolver.resolve('BaseCollection', TIMELINE)).rejects.toThrow(`Resolver: unknown type prefix "Timeline" for hid "${TIMELINE}"`);
            await expect(Resolver.resolveServer('BaseCollection', OTHER_TIMELINE)).rejects.toThrow(`Resolver: timeline ${OTHER_TIMELINE} could not be resolved`);
        });

        it('resolveServer resolves every other hid as resolve does', async () => {
            const getById = jest.spyOn(ViewService.getInstance(), 'getViewById').mockImplementation((hid) => fake(hid));
            spies.push(getById);
            await register(timelineDescriptor, { linkable: 'server', getById: lookup(() => undefined) }, [viewDescriptor]);

            expect(await Resolver.resolveServer('View', VIEW)).toEqual(fake(VIEW));
            await expect(Resolver.resolveServer('BaseCollection', `Nothing.${hidHex(VIEW)}`)).rejects.toThrow('Resolver: unknown type prefix "Nothing"');
            expect(getById.mock.calls).toEqual([[VIEW]]);
        });

        it('refuses plain-value primes — by hid or by schema name — so a forged document never stands in for the stored one', async () => {
            const getById = lookup((hid) => (hid === TIMELINE ? stored(TIMELINE_VALUES) : undefined));
            await register(timelineDescriptor, { linkable: 'server', cache: true, getById });
            const forged = { ...TIMELINE_VALUES, label: 'Forged' };
            const foreign = `Foreign.${hidHex(VIEW)}`;

            Resolver.primeRaw(TIMELINE, forged);
            await Resolver.primeCache(TIMELINE, forged);
            await Resolver.primeCache(foreign, { ...forged, _hid: foreign }, 'Timeline');

            expect((await Resolver.resolveServer('BaseCollection', TIMELINE)).values.label).toBe('Parcel feed');
            expect(getById).toHaveBeenCalledTimes(1);
            await expect(Resolver.resolveServer('BaseCollection', foreign)).rejects.toThrow('Resolver: unknown type prefix "Foreign"');
        });

        it('a built instance primed by server code reaches resolveServer, never resolve', async () => {
            const getById = lookup(() => undefined);
            await register(timelineDescriptor, { linkable: 'server', cache: true, getById });
            const primed = stored(TIMELINE_VALUES);

            await Resolver.primeCache(TIMELINE, primed);

            expect(await Resolver.resolveServer('BaseCollection', TIMELINE)).toBe(primed);
            await expect(Resolver.resolve('BaseCollection', TIMELINE)).rejects.toThrow('Resolver: unknown type prefix "Timeline"');
        });

        it('populate and BaseCollection.resolve keep the hid as for an unknown prefix', async () => {
            const getById = lookup((hid) => (hid === TIMELINE ? stored(TIMELINE_VALUES) : undefined));
            await register(timelineDescriptor, { linkable: 'server', getById });
            const holder = holderOf(TIMELINE);

            const output = await populateByLevel({ maxLevel: 1, data: holder });

            expect(output.feed).toBe(TIMELINE);
            await expect(holder.resolve('feed')).rejects.toThrow(`Resolver: unknown type prefix "Timeline" for hid "${TIMELINE}"`);
            expect(getById).not.toHaveBeenCalled();
        });
    });


    describe('linkable false', () => {

        it('a registered type that is not linkable is an unknown prefix, for resolve and resolveServer', async () => {
            const getById = lookup((hid) => fake(hid));
            await register(timelineDescriptor, { linkable: false, getById });

            await expect(Resolver.resolve('BaseCollection', TIMELINE)).rejects.toThrow(`Resolver: unknown type prefix "Timeline" for hid "${TIMELINE}"`);
            await expect(Resolver.resolveServer('BaseCollection', TIMELINE)).rejects.toThrow(`Resolver: unknown type prefix "Timeline" for hid "${TIMELINE}"`);
            expect(getById).not.toHaveBeenCalled();
        });

        it('… even one its owner holds: neither the registered runtime nor the owner is asked', async () => {
            const getById = lookup((hid) => fake(`probe ${hid}`));
            const owner = jest.spyOn(ViewService.getInstance(), 'getViewById').mockImplementation((hid) => fake(hid));
            spies.push(owner);
            await register(viewDescriptor, { linkable: false, getById });

            await expect(Resolver.resolve('View', VIEW)).rejects.toThrow(`Resolver: unknown type prefix "View" for hid "${VIEW}"`);
            await expect(Resolver.resolveServer('View', VIEW)).rejects.toThrow(`Resolver: unknown type prefix "View" for hid "${VIEW}"`);
            expect(owner).not.toHaveBeenCalled();
            expect(getById).not.toHaveBeenCalled();
        });

        it('populate keeps the hid', async () => {
            await register(timelineDescriptor, { linkable: false, getById: lookup((hid) => stored({ ...TIMELINE_VALUES, _hid: hid })) });

            const output = await populateByLevel({ maxLevel: 1, data: holderOf(TIMELINE) });

            expect(output.feed).toBe(TIMELINE);
        });
    });


    // B8a: where this installation runs an app, resolvable by server code only. The real runtime:
    // AppService computes the instance from its loaded apps on every call.
    describe('the built-in AppInstance (B8a)', () => {
        const APP = fixtureHid('App', 'app');
        const INSTANCE = appOwnedHid('AppInstance', APP);
        let loaded: App;

        function load(host: string): void {
            const service = AppService.getInstance();
            const app = new AppSchema().build({
                _hid: APP, type: 'app', bundle: SAFETY_BUNDLE_HID, name: 'safety.app', label: 'Safety app', version: '1.0.0',
                host, port: 6100, managed: true, alias: 'safety-app',
            });
            const index = service.allApps.findIndex((entry) => entry._hid.toString() === APP);
            if (index >= 0) {
                service.allApps[index] = app;
            } else {
                service.allApps.push(app);
            }
            loaded = app;
        }

        beforeEach(async () => {
            await registry.loadRuntime();
            load('safety-app');
        });

        afterEach(() => {
            const service = AppService.getInstance();
            service.allApps.splice(service.allApps.indexOf(loaded), 1);
        });

        it('resolveServer answers the live instance, built through its schema, and follows a change of the app at once', async () => {
            const first = await Resolver.resolveServer('AppInstance', INSTANCE);
            expect(first).toBeInstanceOf(AppInstance);
            expect(first.values).toStrictEqual({
                _hid: INSTANCE, type: 'appInstance', bundle: SAFETY_BUNDLE_HID, name: 'safety.app', app: APP, host: 'safety-app', port: 6100, managed: true, alias: 'safety-app',
            });

            load('safety-app-2');
            expect((await Resolver.resolveServer('AppInstance', INSTANCE)).values.host).toBe('safety-app-2');
            await expect(Resolver.resolveServer('AppInstance', appOwnedHid('AppInstance', fixtureHid('App', 'user'))))
                .rejects.toThrow(`Resolver: appInstance ${appOwnedHid('AppInstance', fixtureHid('App', 'user'))} could not be resolved`);
        });

        it('resolve refuses it like an unknown prefix; populate and BaseCollection.resolve keep the hid', async () => {
            await expect(Resolver.resolve('AppInstance', INSTANCE)).rejects.toThrow(`Resolver: unknown type prefix "AppInstance" for hid "${INSTANCE}"`);
            expect(await Resolver.resolveOptional('AppInstance', INSTANCE)).toBeUndefined();
            const holder = holderOf(INSTANCE, 'AppInstance');
            expect((await populateByLevel({ maxLevel: 1, data: holder })).feed).toBe(INSTANCE);
            await expect(holder.resolve('feed')).rejects.toThrow(`Resolver: unknown type prefix "AppInstance" for hid "${INSTANCE}"`);
        });

        it('no prime stands in for it: forged plain values, a built instance or a forged schema name', async () => {
            const forged = { _hid: INSTANCE, type: 'appInstance', bundle: SAFETY_BUNDLE_HID, name: 'safety.app', app: APP, host: 'forged.example', port: 443 };
            const foreign = `Foreign.${hidHex(VIEW)}`;
            Resolver.primeRaw(INSTANCE, forged);
            await Resolver.primeCache(INSTANCE, forged);
            await Resolver.primeCache(INSTANCE, stored(forged));
            await Resolver.primeCache(foreign, { ...forged, _hid: foreign }, 'AppInstance');

            expect((await Resolver.resolveServer('AppInstance', INSTANCE)).values.host).toBe('safety-app');
            await expect(Resolver.resolve('AppInstance', INSTANCE)).rejects.toThrow(`Resolver: unknown type prefix "AppInstance" for hid "${INSTANCE}"`);
            await expect(Resolver.resolveServer('BaseCollection', foreign)).rejects.toThrow('Resolver: unknown type prefix "Foreign"');
        });
    });
});


/** The message a rejected resolution carries; '' when it resolves. */
async function messageOf(resolution: Promise<unknown>): Promise<string> {
    try {
        await resolution;
        return '';
    } catch (error) {
        return (error as Error).message;
    }
}


/** A document with one reference (`feed`) to a timeline — the shape of a layout slot's `timelineReference` — or to another type. */
function holderOf(hid: string, type = 'Timeline'): BaseCollection {
    const schema = new Schema('BaseCollection').load({
        feed: { type: 'field', fieldType: 'reference', bundle: SAFETY_BUNDLE_HID, name: 'feed', label: 'Feed', reference: { type } },
    });
    return schema.build({ feed: hid });
}
