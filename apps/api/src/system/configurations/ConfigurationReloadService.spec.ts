import { jest } from '@jest/globals';
import TestSetup from '../../../test/TestSetup.js';
import ConfigurationGenerator from '../../../test/ConfigurationGenerator.js';
import BundleService from '../bundles/BundleService.js';
import ContentService from '../content/ContentService.js';
import type { IValues } from '../fields/BaseCollection.js';
import type Field from '../fields/Field.js';
import FieldService from '../fields/FieldService.js';
import Resolver from '../resolver/Resolver.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import HerpId from '../utils/idProvider/IdProvider.js';
import ConfigurationService from './ConfigurationService.js';
import ConfigurationReloadService from './ConfigurationReloadService.js';

/**
 * @file Unit tests of ConfigurationReloadService: after a reload the Resolver answers with the
 * rebuilt configurations, not with the ones it cached before, and a content schema that does not
 * build is reported in the system log.
 */

describe('ConfigurationReloadService', () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle();
    const field: IValues = {
        ...ConfigurationGenerator.fields.fieldString(),
        name: 'title',
        label: 'Old label',
        bundle: bundle._hid.toString(),
    };
    // The entity names its field by hid, so building its content schema resolves the field.
    const entity = ConfigurationGenerator.entities.entity({ numberOfFields: 0, bundle: bundle._hid.toString() });
    (entity.fields as Record<string, unknown>).title = field._hid;
    const spies: Array<{ mockRestore: () => void }> = [];

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration(field);
        test.addConfiguration(entity as unknown as IValues);
        await test.beforeAll();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        // The file snapshot stays as the test setup filled it; the registries rebuild from it.
        spies.push(jest.spyOn(ConfigurationService.getInstance(), 'loadConfigurations').mockResolvedValue(undefined));
    });
    afterEach(async () => {
        // Only this spec's spies: the test setup's own mocks serve the configurations a reload reads.
        for (const spy of spies.splice(0)) spy.mockRestore();
        await test.afterEach();
    });

    // The registries rebuild into new instances; a Resolver cache without expiry kept handing out
    // the old ones (an edited layout, a changed field widget) until a restart.
    it('drops the configurations the Resolver cached before the reload', async () => {
        const hid = BundleService.getInstance().getBundleByName('system')._hid.toString();
        const before = await Resolver.resolve('Bundle', hid);

        await ConfigurationReloadService.getInstance().reload();

        // Compared by identity as booleans: a failing toBe would try to print two bundles, whose
        // Joi schemas jest's pretty-printer chokes on.
        const rebuilt = BundleService.getInstance().getBundleByName('system');
        expect(rebuilt === before).toBe(false);
        expect(await Resolver.resolve('Bundle', hid) === rebuilt).toBe(true);
    });

    // The content schemas rebuild inside the reload and take their entity's fields through the
    // Resolver: cleared only at the end, it handed them the field instances from before the edit.
    it('a field definition changed under the same hid reaches the content schema', async () => {
        const fieldHid = String(field._hid);
        const labelInContentSchema = (): string => {
            const fields = ContentService.getInstance().getContentSchemaByName(bundle.name, entity.name).fields as unknown as Record<string, Field>;
            return String(fields.title?.getDefinition().label);
        };
        // Boot populated the entity through the Resolver: the field is cached.
        expect((await Resolver.resolve('Field', fieldHid)).values.label).toBe('Old label');
        expect(labelInContentSchema()).toBe('Old label');

        // An operator edits the field's yml.
        const stored = test.configurations.find((item) => item._hid === fieldHid);
        if (!stored) throw new Error('The field fixture is missing');
        stored.label = 'New label';

        await ConfigurationReloadService.getInstance().reload();

        expect(FieldService.getInstance().getFieldById(fieldHid)?.values.label).toBe('New label');
        expect((await Resolver.resolve('Field', fieldHid)).values.label).toBe('New label');
        expect(labelInContentSchema()).toBe('New label');
    });

    // An app install ends in a reload. An entity it delivered whose content schema does not build
    // used to be reported on the console only; every read of it then failed with "Schema ... does
    // not exist", and the system log had nothing on the cause.
    describe('a content schema that does not build', () => {
        const messages = (): Array<string> => logSpy.mock.calls.map(([entry]) => entry.message);
        let logSpy: jest.SpiedFunction<SystemLogMessageService['log']>;

        beforeEach(() => {
            logSpy = jest.spyOn(SystemLogMessageService.getInstance(), 'log');
            spies.push(logSpy);
        });

        it('is reported in the system log for an entity that arrived with the reload', async () => {
            const arrived = ConfigurationGenerator.entities.entity({ numberOfFields: 0, bundle: bundle._hid.toString() });
            (arrived.fields as Record<string, unknown>).ghost = new HerpId('Field__string').toString();
            // Into the file snapshot directly: addConfiguration is for the boot, the reload reads this.
            test.configurations.push(arrived as unknown as IValues);
            try {
                await ConfigurationReloadService.getInstance().reload();

                expect(messages()).toContainEqual(expect.stringContaining(`The entity "${arrived.name}" has no valid content schema:`));
            } finally {
                test.configurations.splice(test.configurations.findIndex((item) => item._hid === arrived._hid), 1);
            }
        });

        it('keeps the schema an entity had, and the log says so', async () => {
            const stored = test.configurations.find((item) => item._hid === entity._hid);
            if (!stored) throw new Error('The entity fixture is missing');
            const fields = stored.fields as Record<string, unknown>;
            fields.ghost = new HerpId('Field__string').toString();
            try {
                await ConfigurationReloadService.getInstance().reload();

                expect(messages()).toContainEqual(expect.stringContaining(`The content schema of the entity "${entity.name}" could not be rebuilt and stays as it was:`));
                expect(ContentService.getInstance().getContentSchemaByName(bundle.name, entity.name)).toBeDefined();
            } finally {
                delete fields.ghost;
            }
        });
    });
});
