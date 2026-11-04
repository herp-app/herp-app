import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import type { MigrationAction } from 'herp-types';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Mongoose from 'mongoose';
import nconf from 'nconf';
import ConfigurationGenerator from '../../../test/ConfigurationGenerator.js';
import ContentGenerator from '../../../test/ContentGenerator.js';
import TestSetup from '../../../test/TestSetup.js';
import { FIXTURE_BUNDLE, FIXTURE_BUNDLE_FILE, FIXTURE_BUNDLE_HID, FIXTURE_BUNDLE_PATH, fixtureHid } from '../../../test/configTree/configTree.js';
import { tempBase, writeTree } from '../../../test/configTypes/tempConfigTree.js';
import AssetTypeResolver from '../../resolvers/AssetTypeResolver.js';
import BundleResolver from '../../resolvers/BundleResolver.js';
import DashboardResolver from '../../resolvers/DashboardResolver.js';
import DisplayResolver from '../../resolvers/DisplayResolver.js';
import EntityResolver from '../../resolvers/EntityResolver.js';
import FieldResolver from '../../resolvers/FieldResolver.js';
import FieldWidgetResolver from '../../resolvers/FieldWidgetResolver.js';
import FormResolver from '../../resolvers/FormResolver.js';
import LayoutResolver from '../../resolvers/LayoutResolver.js';
import MenuResolver from '../../resolvers/MenuResolver.js';
import PersonaResolver from '../../resolvers/PersonaResolver.js';
import TimelineResolver from '../../resolvers/TimelineResolver.js';
import ViewResolver from '../../resolvers/ViewResolver.js';
import WorkflowResolver from '../../resolvers/WorkflowResolver.js';
import type { IAssetType } from '../assetTypes/AssetType.js';
import type { IBundle } from '../bundles/Bundle.js';
import SystemConfigurationService from '../configurations/SystemConfigurationService.js';
import type { IDashboard } from '../dashboards/Dashboard.js';
import type { IDisplay } from '../displays/Display.js';
import type { IEntity } from '../entities/Entity.js';
import type { IValues } from '../fields/BaseCollection.js';
import type { IField } from '../fields/Field.js';
import type { IFieldWidget } from '../fieldWidgets/FieldWidget.js';
import type { IForm } from '../forms/Form.js';
import type { ILayout } from '../layout/Layout.js';
import type { IMenu } from '../menu/Menu.js';
import { bundleToEnsureOperations } from '../migrations/bundleToEnsureOperations.js';
import ConfigMigrationAdapter from '../migrations/ConfigMigrationAdapter.js';
import MigrationExecutor from '../migrations/MigrationExecutor.js';
import MigrationService from '../migrations/MigrationService.js';
import MigrationTracker from '../migrations/MigrationTracker.js';
import type { IPersona } from '../personas/Persona.js';
import Resolver from '../resolver/Resolver.js';
import type { ITimeline } from '../timelines/Timeline.js';
import type User from '../user/User.js';
import type { IView } from '../views/View.js';
import type { IWorkflow } from '../workflows/Workflow.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { configNameParamsOf, configNameProblems } from './configNames.js';

/**
 * @file A config name is no path. The rule (configNameProblems): letters, digits, `_` and `-` pass,
 * an absent value too, anything else is named with its key and its JSON-quoted value. The params it
 * applies to (configNameParamsOf): the bundle and the naming param of every registered type's ensure
 * and remove, each instruction's own (a dock's key among them), none of an action no config
 * operation implements. And two of the ways a name reaches a config file, each refused with nothing
 * written, inside the tree or beside it: a designer's create through its resolver — what its REST
 * route calls — into a real MigrationService and ConfigMigrationAdapter on a temp tree, for every
 * type a designer creates, by default and with writeEnsureMigrations on, where the refusal comes
 * before the migration file and its folder; and a captured bundle applied through the migration
 * executor, its documents' names, a translation's language and the bundle's own name. A name within
 * the rule is written in both. The third way, an app delivery, is refused before its first write by
 * validateAppConfigurations (its spec, and performInstall's).
 */

/** Out of the tree, into a folder below, a backslash and a leading dot. */
const NON_NAMES = ['../../../escaped', 'sub/probe', 'sub\\probe', '.hidden'];

/** Every file and folder below `directory`, folders ending in `/`, sorted. */
async function entriesBelow(directory: string): Promise<Array<string>> {
    const entries: Array<string> = [];
    const walk = async (current: string): Promise<void> => {
        for (const entry of await Fs.promises.readdir(current, { withFileTypes: true })) {
            const fullPath = Path.join(current, entry.name);
            const relativePath = Path.relative(directory, fullPath);
            if (entry.isDirectory()) {
                entries.push(`${relativePath}/`);
                await walk(fullPath);
            } else {
                entries.push(relativePath);
            }
        }
    };
    await walk(directory);
    return entries.sort();
}

/** The refusal of the value of `key`. */
function refusal(key: string, value: string): string {
    return `${key} ${JSON.stringify(value)} is no config name: it becomes part of a file path, so it may hold letters, digits, "_" and "-" only`;
}


describe('configNameProblems', () => {

    it('lets letters, digits, "_" and "-" pass, a number as it reads, and an absent value, which steers no path', () => {
        const params = { name: 'form_addresses', bundle: 'masterdata-management', language: 'de', year: 2024, unset: undefined, cleared: null };
        expect(configNameProblems(params, ['name', 'bundle', 'language', 'year', 'unset', 'cleared', 'missing'])).toEqual([]);
    });

    it('names every other value with its key, JSON-quoted, so no control character reaches a message', () => {
        const values: Record<string, unknown> = {
            up: '../escaped', down: 'sub/probe', back: 'sub\\probe', dot: '.hidden', empty: '', space: 'two words',
            dotted: 'pricing.herp.app', umlaut: 'Straße', newline: 'probe\n', fraction: 1.5, object: { name: 'probe' }, list: ['probe'], flag: true,
        };
        expect(configNameProblems(values, Object.keys(values))).toEqual([
            refusal('up', '../escaped'), refusal('down', 'sub/probe'), refusal('back', 'sub\\probe'), refusal('dot', '.hidden'),
            refusal('empty', ''), refusal('space', 'two words'), refusal('dotted', 'pricing.herp.app'), refusal('umlaut', 'Straße'),
            'newline "probe\\n" is no config name: it becomes part of a file path, so it may hold letters, digits, "_" and "-" only',
            'fraction 1.5 is no config name: it becomes part of a file path, so it may hold letters, digits, "_" and "-" only',
            'object of type object is no config name: it becomes part of a file path, so it may hold letters, digits, "_" and "-" only',
            'list of type object is no config name: it becomes part of a file path, so it may hold letters, digits, "_" and "-" only',
            'flag of type boolean is no config name: it becomes part of a file path, so it may hold letters, digits, "_" and "-" only',
        ]);
    });
});


describe('configNameParamsOf', () => {
    const registry = ConfigTypeRegistry.getInstance();

    it('names the bundle and the naming param of every registered type\'s ensure and remove', () => {
        const written = registry.list().filter((descriptor) => registry.nameParamOf(descriptor.type));
        const actions = written.flatMap((descriptor) => {
            const typeName = `${descriptor.type.charAt(0).toUpperCase()}${descriptor.type.slice(1)}`;
            return [`ensure${typeName}`, `remove${typeName}`] as Array<MigrationAction>;
        });
        expect(actions.map((action) => `${action} ${configNameParamsOf(action).join(',')}`)).toEqual(
            actions.map((action) => `${action} ${action.endsWith('Translation') ? 'bundle,language' : 'bundle,name'}`),
        );
        expect(actions).toEqual(expect.arrayContaining(['ensureField', 'removeField', 'ensureTranslation', 'removeBundle']));
    });

    it('names an instruction\'s bundle, what it creates or renames to and the key it docks under, and nothing it only looks up', () => {
        const instructions: Array<MigrationAction> = ['createEntity', 'renameEntity', 'ensureFieldInEntity', 'addField', 'renameField', 'changeFieldType', 'setDefault'];
        expect(Object.fromEntries(instructions.map((action) => [action, configNameParamsOf(action)]))).toEqual({
            createEntity: ['bundle', 'name'],
            renameEntity: ['bundle', 'to'],
            ensureFieldInEntity: ['bundle', 'key'],
            addField: ['bundle', 'name'],
            renameField: ['bundle', 'to'],
            changeFieldType: ['bundle'],
            setDefault: ['bundle'],
        });
    });

    it('names nothing of an action no config operation implements', () => {
        expect(['script', 'databaseScript', 'ensureGizmo', 'removeApp'].map((action) => configNameParamsOf(action as MigrationAction))).toEqual([[], [], [], []]);
        expect(['constructor', '__proto__', 'toString'].map((action) => configNameParamsOf(action as MigrationAction))).toEqual([[], [], []]);
    });
});


/** The bundle every designer create files its document under. */
const BUNDLE_NAME = 'cn';

/** One config type a designer creates, the way its designer creates it. */
interface ICreateCase {
    type: string;
    /** The yml a create of the document as it stands writes, relative to the tree. */
    file: string;
    document: (context: { bundle: string; entity: string }) => IValues;
    create: (document: IValues, user: User) => Promise<unknown>;
}

const CREATES: Array<ICreateCase> = [
    {
        type: 'timeline',
        file: `${BUNDLE_NAME}/timelines/parcels.timeline.yml`,
        document: ({ bundle, entity }) => ({ type: 'timeline', bundle, name: 'parcels', label: 'Parcels', target: entity }),
        create: (document, user) => TimelineResolver.getInstance().createTimeline(document as ITimeline, user, 'test'),
    },
    {
        type: 'form',
        file: `${BUNDLE_NAME}/forms/parcels.form.yml`,
        document: ({ bundle, entity }) => ({ type: 'form', bundle, name: 'parcels', label: 'Parcels', entity }),
        create: (document, user) => FormResolver.getInstance().createForm(document as IForm, user, 'test'),
    },
    {
        type: 'display',
        file: `${BUNDLE_NAME}/displays/parcels.display.yml`,
        document: ({ bundle, entity }) => ({ type: 'display', bundle, name: 'parcels', label: 'Parcels', entity }),
        create: (document, user) => DisplayResolver.getInstance().createDisplay(document as IDisplay, user, 'test'),
    },
    {
        type: 'dashboard',
        file: `${BUNDLE_NAME}/dashboards/parcels.dashboard.yml`,
        document: ({ bundle }) => ({ type: 'dashboard', bundle, name: 'parcels', label: 'Parcels' }),
        create: (document, user) => DashboardResolver.getInstance().createDashboard(document as IDashboard, user, 'test'),
    },
    {
        type: 'persona',
        file: `${BUNDLE_NAME}/personas/parcels.persona.yml`,
        // The root menu of the system's default persona.
        document: ({ bundle }) => ({ type: 'persona', bundle, name: 'parcels', label: 'Parcels', icon: 'inventory', color: 'primary', primaryMenu: 'Menu.6058c25d2b7824c9382005c7' }),
        create: (document, user) => PersonaResolver.getInstance().createPersona(document as IPersona, user),
    },
    {
        type: 'fieldWidget',
        file: `${BUNDLE_NAME}/fieldWidgets/parcels.fieldWidget.yml`,
        // A code widget type of string fields, for the system description field.
        document: ({ bundle }) => ({
            type: 'fieldWidget', bundle, name: 'parcels', label: 'Parcels',
            widgetType: 'FieldWidgetType.61e53d8783cb2a7fa58547c1', forField: SystemConfigurationService.getInstance().getHid('field', 'system', 'description'),
        }),
        create: (document, user) => FieldWidgetResolver.getInstance().createFieldWidget(document as IFieldWidget, user, 'test'),
    },
    {
        type: 'view',
        file: `${BUNDLE_NAME}/views/parcels.view.yml`,
        document: ({ bundle, entity }) => ({ type: 'view', bundle, name: 'parcels', label: 'Parcels', entity }),
        create: (document, user) => ViewResolver.getInstance().createView(document as IView, user, 'test'),
    },
    {
        type: 'assetType',
        file: `${BUNDLE_NAME}/assetTypes/parcels.assetType.yml`,
        document: ({ bundle }) => ({ type: 'assetType', bundle, name: 'parcels', label: 'Parcels', allowed: { extensions: ['pdf'] } }),
        create: (document, user) => AssetTypeResolver.getInstance().createAssetType(document as IAssetType, user, 'test'),
    },
    {
        type: 'workflow',
        file: `${BUNDLE_NAME}/workflows/parcels.workflow.yml`,
        document: ({ bundle }) => ({ type: 'workflow', bundle, name: 'parcels', label: 'Parcels' }),
        create: (document, user) => WorkflowResolver.getInstance().createWorkflow(document as IWorkflow, user, 'test'),
    },
    {
        type: 'menu',
        file: `${BUNDLE_NAME}/menus/parcels.menu.yml`,
        document: ({ bundle }) => ({ type: 'menu', bundle, name: 'parcels', label: 'Parcels', action: { custom: 'parcels' } }),
        create: (document, user) => MenuResolver.getInstance().createMenu(document as IMenu, user),
    },
    {
        type: 'layout',
        file: `${BUNDLE_NAME}/layouts/parcels.layout.yml`,
        document: ({ bundle }) => ({ type: 'layout', bundle, name: 'parcels', label: 'Parcels', root: { id: 'root-region', layout: 'stack', elements: [{ slot: { id: 'slot-main' } }] } }),
        create: (document, user) => LayoutResolver.getInstance().createLayout(document as ILayout, user, 'test'),
    },
    {
        type: 'bundle',
        file: 'parcels/parcels.bundle.yml',
        document: () => ({ type: 'bundle', name: 'parcels', label: 'Parcels' }),
        create: (document, user) => BundleResolver.getInstance().createBundle(document as IBundle, user),
    },
    {
        type: 'entity',
        file: `${BUNDLE_NAME}/entities/parcel.entity.yml`,
        document: ({ bundle }) => ({ type: 'entity', bundle, name: 'parcel', label: 'Parcel', fields: {} }),
        create: (document, user) => EntityResolver.getInstance().createEntity(document as IEntity, user),
    },
    {
        type: 'field',
        file: `${BUNDLE_NAME}/fields/weight.field.yml`,
        document: ({ bundle }) => ({ type: 'field', bundle, name: 'weight', label: 'Weight', fieldType: 'string' }),
        create: (document, user) => FieldResolver.getInstance().createField(document as IField, user, 'test'),
    },
];


describe('a designer\'s create, what its REST route calls, refuses a name that is no config name and writes nothing', () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: BUNDLE_NAME });
    /** The temp folder the tree lies in, so a write steered out of the tree still lands below it. */
    let parent: string;
    let root: string;
    let mockedMigrations: MigrationService;
    /** The database of the migration tracker, which a migration file is recorded in. */
    let mongoServer: MongoMemoryServer;
    let restoreLog: () => void = () => undefined;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        await test.beforeAll();
        mongoServer = await MongoMemoryServer.create();
        await Mongoose.connect(mongoServer.getUri());
        const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        restoreLog = () => log.mockRestore();
    });
    afterAll(async () => {
        restoreLog();
        await Mongoose.disconnect();
        await mongoServer.stop();
        await test.afterAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
        parent = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-config-names-'));
        root = Path.join(parent, 'tree');
        // The bundle as the configuration holds it, so a writer looking it up by name finds its hid.
        await writeTree(root, { [`${BUNDLE_NAME}/${BUNDLE_NAME}.bundle.yml`]: yaml.dump(bundle) });

        mockedMigrations = MigrationService.getInstance();
        Reflect.set(MigrationService, 'instance', undefined);
        MigrationService.getInstance().registerAdapter(new ConfigMigrationAdapter(root));
        await MigrationService.getInstance().init(root);
    });

    afterEach(async () => {
        Reflect.set(MigrationService, 'instance', mockedMigrations);
        Resolver.clearCache();
        await test.afterEach();
        await Mongoose.connection.dropDatabase();
        await Fs.promises.rm(parent, { recursive: true, force: true });
    });

    /** The context a designer creates in: the bundle above, and an entity to point at. */
    function contextOf(): { bundle: string; entity: string } {
        return { bundle: bundle._hid.toString(), entity: SystemConfigurationService.getInstance().getHid('entity', 'system', 'users') };
    }


    it.each(CREATES)('$type', async (c) => {
        const user = test.createUser(ContentGenerator.users.user());
        const before = await entriesBelow(parent);

        for (const nonName of NON_NAMES) {
            await expect(c.create({ ...c.document(contextOf()), name: nonName }, user)).rejects.toThrow(refusal('name', nonName));
        }
        expect(await entriesBelow(parent)).toEqual(before);

        await c.create(c.document(contextOf()), user);
        expect(await entriesBelow(parent)).toContain(Path.join('tree', c.file));
    });

    // A config-only create keeps a migration file then, in its bundle's migrations folder. Refused
    // only by the adapter, it would leave that folder behind. Other names than above: a create's
    // service holds the document before its migration runs, so a refused name stays taken there.
    it.each(CREATES)('with writeEnsureMigrations on, $type before its migration file and folder', async (c) => {
        const user = test.createUser(ContentGenerator.users.user());
        const before = await entriesBelow(parent);
        nconf.set('configurationManagement:writeEnsureMigrations', 'on');
        try {
            for (const nonName of NON_NAMES.map((name) => `${name}-2`)) {
                await expect(c.create({ ...c.document(contextOf()), name: nonName }, user)).rejects.toThrow(refusal('name', nonName));
            }
        } finally {
            nconf.set('configurationManagement:writeEnsureMigrations', undefined);
        }
        expect(await entriesBelow(parent)).toEqual(before);
    });
});


describe('a captured bundle refuses, when applied, a name that is no config name and writes nothing', () => {

    const VIEW_HID = fixtureHid('View', 'viewDoc');
    const ENTITY_HID = fixtureHid('Entity', 'entity');
    const FIELD_HID = fixtureHid('Field__string', 'field');
    const TRANSLATION_HID = fixtureHid('Translation', 'translationDe');
    let parent: string;
    let root: string;
    let executor: MigrationExecutor;
    let restoreLog: () => void = () => undefined;

    /** The documents of the fixture bundle, each named `name` (a translation by its language). */
    function documents(name: string): Array<Record<string, unknown>> {
        return [
            { _hid: FIXTURE_BUNDLE_HID, type: 'bundle', name: FIXTURE_BUNDLE, label: 'Safety net' },
            { _hid: ENTITY_HID, type: 'entity', bundle: FIXTURE_BUNDLE_HID, name, label: 'Parcel', fields: { weight: FIELD_HID } },
            { _hid: FIELD_HID, type: 'field', bundle: FIXTURE_BUNDLE_HID, name, label: 'Weight', fieldType: 'string' },
            { _hid: TRANSLATION_HID, type: 'translation', bundle: FIXTURE_BUNDLE_HID, language: name, strings: { Parcel: 'Paket' } },
            { _hid: VIEW_HID, type: 'view', bundle: FIXTURE_BUNDLE_HID, name, label: 'Parcels', entity: ENTITY_HID },
        ];
    }

    /** What applying each operation did: `<action> ok`, or `<action>` and the error. */
    async function applied(bundleName: string, name: string): Promise<Array<string>> {
        const outcomes: Array<string> = [];
        for (const operation of bundleToEnsureOperations(documents(name), bundleName, FIXTURE_BUNDLE_HID)) {
            try {
                await executor.applyOperations([operation]);
                outcomes.push(`${operation.action} ok`);
            } catch (error) {
                outcomes.push(`${operation.action} ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        return outcomes;
    }

    beforeAll(() => {
        const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        restoreLog = () => log.mockRestore();
    });
    afterAll(() => {
        restoreLog();
    });

    beforeEach(async () => {
        parent = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-config-names-capture-'));
        root = Path.join(parent, 'tree');
        await writeTree(root, { [FIXTURE_BUNDLE_PATH]: FIXTURE_BUNDLE_FILE });
        executor = new MigrationExecutor(new MigrationTracker());
        executor.registerAdapter(new ConfigMigrationAdapter(root));
    });

    afterEach(async () => {
        await Fs.promises.rm(parent, { recursive: true, force: true });
    });


    it('refuses every operation naming a document, a language or a bundle that is no config name', async () => {
        const before = await entriesBelow(parent);
        for (const nonName of NON_NAMES) {
            // The bundle itself stays well named: everything filed under it names itself by `nonName`.
            expect(await applied(FIXTURE_BUNDLE, nonName)).toEqual([
                'ensureBundle ok',
                `ensureEntity Adapter "config" failed on action "ensureEntity": ${refusal('name', nonName)}`,
                `ensureField Adapter "config" failed on action "ensureField": ${refusal('name', nonName)}`,
                // The entity it docks into was refused above; its key, `weight`, is a config name.
                `ensureFieldInEntity Adapter "config" failed on action "ensureFieldInEntity": Entity "${nonName}" not found in bundle "${FIXTURE_BUNDLE}"`,
                `ensureView Adapter "config" failed on action "ensureView": ${refusal('name', nonName)}`,
                `ensureTranslation Adapter "config" failed on action "ensureTranslation": ${refusal('language', nonName)}`,
            ]);
            // A bundle whose own name is none: every operation of its capture names it.
            const refused = (action: string): string => `${action} Adapter "config" failed on action "${action}": ${refusal('bundle', nonName)}`;
            expect(await applied(nonName, 'parcels')).toEqual(
                ['ensureBundle', 'ensureEntity', 'ensureField', 'ensureFieldInEntity', 'ensureView', 'ensureTranslation'].map(refused),
            );
        }
        expect(await entriesBelow(parent)).toEqual(before);
    });

    it('writes a capture whose names are within the rule', async () => {
        expect(await applied(FIXTURE_BUNDLE, 'parcel_list-2')).toEqual([
            'ensureBundle ok', 'ensureEntity ok', 'ensureField ok', 'ensureFieldInEntity ok', 'ensureView ok', 'ensureTranslation ok',
        ]);
        expect((await entriesBelow(root)).filter((entry) => !entry.endsWith('/'))).toEqual([
            `${FIXTURE_BUNDLE}/entities/parcel_list-2.entity.yml`,
            `${FIXTURE_BUNDLE}/fields/parcel_list-2.field.yml`,
            FIXTURE_BUNDLE_PATH,
            `${FIXTURE_BUNDLE}/translation.${FIXTURE_BUNDLE}.parcel_list-2.yml`,
            `${FIXTURE_BUNDLE}/views/parcel_list-2.view.yml`,
        ]);
    });
});
