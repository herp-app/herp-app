import { jest } from '@jest/globals';
import TestSetup from '../../../test/TestSetup.js';
import ConfigurationGenerator from '../../../test/ConfigurationGenerator.js';
import ContentGenerator from '../../../test/ContentGenerator.js';
import type BaseCollection from '../fields/BaseCollection.js';
import type { IValues } from '../fields/BaseCollection.js';
import ContentService from '../content/ContentService.js';
import type Content from '../content/Content.js';
import type ContentSchema from '../content/ContentSchema.js';
import type { IRole } from '../user/Role.js';
import HerpId from '../utils/idProvider/IdProvider.js';
import { contentTypeOf } from 'herp-types';
import Resolver from './Resolver.js';

/**
 * @file Unit tests of the Resolver cache against writes that land while a read is in flight: a
 * record read (or staged, or primed) before an `invalidate` or `clearCache` reaches its caller, but
 * never the cache — otherwise the stale record answers every later resolve until a restart.
 */

/** A promise the test opens by hand: holds a read on its way until the write has landed. */
function gate(): { wait: Promise<void>; open: () => void } {
    let open: () => void = () => undefined;
    const wait = new Promise<void>((resolve) => { open = resolve; });
    return { wait, open };
}

describe('Resolver: reads in flight', () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle();
    const entity = ConfigurationGenerator.entities.entity({
        numberOfFields: 0,
        bundle: bundle._hid.toString(),
        fields: [{ ...ConfigurationGenerator.fields.fieldString(), name: 'title' }],
    });
    const spies: Array<{ mockRestore: () => void }> = [];

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration(entity as unknown as IValues);
        await test.beforeAll();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => {
        // Only this spec's spies: the test setup's own mocks (configurations, Mongo) stay in place.
        for (const spy of spies.splice(0)) { spy.mockRestore(); }
        await test.afterEach();
    });

    const READ = ContentGenerator.users.permission('Content__his__order', ['read']);
    const UPDATE = ContentGenerator.users.permission('Content__his__order', ['read', 'update']);

    const roleSchema = (): ContentSchema => ContentService.getInstance().getContentSchemaByName('system', 'roles');
    const recordSchema = (): ContentSchema => ContentService.getInstance().getContentSchemaByName(bundle.name, entity.name);
    const recordHid = (): string => new HerpId(contentTypeOf(bundle.name, entity.name)).toString();
    const author = new HerpId('Content__system__users').toString();
    /** A complete record: staged and primed values only count when they would pass a read. */
    const record = (hid: string, title: string): IValues => ({
        _hid: hid,
        title,
        createdAt: new Date(),
        createdBy: author,
        updatedAt: new Date(),
        updatedBy: author,
        deleted: false,
    });
    const actionsOf = (role: BaseCollection): Array<Array<string>> =>
        (role.values.permissions as Array<{ actions: Array<string> }>).map((permission) => permission.actions);

    /**
     * The database answers every read with the role as stored at that moment; the first answer is
     * held back until `held` opens, `reached` tells the test it has been read.
     */
    const databaseHoldingFirstRead = (current: () => IRole, reached: () => void, held: Promise<void>) => {
        let calls = 0;
        const spy = jest.spyOn(ContentService.getInstance(), 'getByNameAndId').mockImplementation(async () => {
            calls += 1;
            const answer = roleSchema().build(current()) as Content;
            if (calls === 1) {
                reached();
                await held;
            }
            return answer;
        });
        spies.push(spy);
        return spy;
    };

    /** Holds the first schema lookup back until `held` opens; `reached` tells the test it started. */
    const schemaLookupHoldingFirst = (reached: () => void, held: Promise<void>) => {
        const getSchema = Resolver.getSchema.bind(Resolver);
        const spy = jest.spyOn(Resolver, 'getSchema').mockImplementationOnce(async (type: string) => {
            reached();
            await held;
            return getSchema(type);
        });
        spies.push(spy);
        return spy;
    };

    it('does not cache a record it read before an invalidate that landed meanwhile', async () => {
        const roleHid = new HerpId('Content__system__roles').toString();
        let stored: IRole = { ...ContentGenerator.users.role([UPDATE]), _hid: roleHid };
        const reached = gate();
        const database = gate();
        const read = databaseHoldingFirstRead(() => stored, reached.open, database.wait);

        // Request A misses the cache and reads the role …
        const inFlight = Resolver.resolve('BaseCollection', roleHid);
        await reached.wait;
        // … the permission write lands and invalidates (setAppRolePermissions) …
        stored = { ...stored, permissions: [READ] };
        Resolver.invalidate(roleHid);
        // … and only then does the old answer arrive.
        database.open();

        // A started before the write and gets what it read; B, after the write, reads again.
        expect(actionsOf(await inFlight)).toEqual([['read', 'update']]);
        expect(actionsOf(await Resolver.resolve('BaseCollection', roleHid))).toEqual([['read']]);
        expect(read).toHaveBeenCalledTimes(2);
    });

    it('does not cache a record it read before a clearCache that ran meanwhile', async () => {
        const roleHid = new HerpId('Content__system__roles').toString();
        let stored: IRole = { ...ContentGenerator.users.role([UPDATE]), _hid: roleHid };
        const reached = gate();
        const database = gate();
        databaseHoldingFirstRead(() => stored, reached.open, database.wait);

        const inFlight = Resolver.resolve('BaseCollection', roleHid);
        await reached.wait;
        // A migration or a configuration reload drops the whole cache (it also forgets the
        // per-hid versions, so only the generation can tell the read it is outdated).
        stored = { ...stored, permissions: [READ] };
        Resolver.clearCache();
        database.open();

        expect(actionsOf(await inFlight)).toEqual([['read', 'update']]);
        expect(actionsOf(await Resolver.resolve('BaseCollection', roleHid))).toEqual([['read']]);
    });

    it('does not cache a staged value an invalidate overtook while its schema loaded', async () => {
        const hid = recordHid();
        Resolver.primeRaw(hid, record(hid, 'staged'));
        const reached = gate();
        const lookup = gate();
        schemaLookupHoldingFirst(reached.open, lookup.wait);
        spies.push(jest.spyOn(ContentService.getInstance(), 'getByNameAndId')
            .mockImplementation(async () => recordSchema().build(record(hid, 'written')) as Content));

        const inFlight = Resolver.resolve('BaseCollection', hid);
        await reached.wait;
        Resolver.invalidate(hid);
        lookup.open();

        expect((await inFlight).values.title).toBe('staged');
        expect((await Resolver.resolve('BaseCollection', hid)).values.title).toBe('written');
    });

    it('does not cache primed values an invalidate overtook while their schema loaded', async () => {
        const hid = recordHid();
        const reached = gate();
        const lookup = gate();
        schemaLookupHoldingFirst(reached.open, lookup.wait);
        spies.push(jest.spyOn(ContentService.getInstance(), 'getByNameAndId')
            .mockImplementation(async () => recordSchema().build(record(hid, 'written')) as Content));

        const priming = Resolver.primeCache(hid, record(hid, 'primed'));
        await reached.wait;
        Resolver.invalidate(hid);
        lookup.open();
        await priming;

        expect((await Resolver.resolve('BaseCollection', hid)).values.title).toBe('written');
    });

    it('does not let primed values replace the record a resolve cached while their schema loaded', async () => {
        const hid = recordHid();
        const reached = gate();
        const lookup = gate();
        schemaLookupHoldingFirst(reached.open, lookup.wait);
        const read = jest.spyOn(ContentService.getInstance(), 'getByNameAndId')
            .mockImplementation(async () => recordSchema().build(record(hid, 'read')) as Content);
        spies.push(read);

        const priming = Resolver.primeCache(hid, record(hid, 'primed'));
        await reached.wait;
        expect((await Resolver.resolve('BaseCollection', hid)).values.title).toBe('read');
        lookup.open();
        await priming;

        // primeCache never overwrites an entry, also not one that appeared while it waited.
        expect((await Resolver.resolve('BaseCollection', hid)).values.title).toBe('read');
        expect(read).toHaveBeenCalledTimes(1);
    });
});
