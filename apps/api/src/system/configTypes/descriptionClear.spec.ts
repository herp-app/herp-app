import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import ConfigurationGenerator from '../../../test/ConfigurationGenerator.js';
import ContentGenerator from '../../../test/ContentGenerator.js';
import TestSetup from '../../../test/TestSetup.js';
import { readDocuments, tempBase, writeTree } from '../../../test/configTypes/tempConfigTree.js';
import AssetTypeResolver from '../../resolvers/AssetTypeResolver.js';
import BundleResolver from '../../resolvers/BundleResolver.js';
import DashboardResolver from '../../resolvers/DashboardResolver.js';
import DisplayResolver from '../../resolvers/DisplayResolver.js';
import EntityResolver from '../../resolvers/EntityResolver.js';
import FieldWidgetResolver from '../../resolvers/FieldWidgetResolver.js';
import FormResolver from '../../resolvers/FormResolver.js';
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
import type { IFieldWidget } from '../fieldWidgets/FieldWidget.js';
import type { IForm } from '../forms/Form.js';
import ConfigMigrationAdapter from '../migrations/ConfigMigrationAdapter.js';
import MigrationService from '../migrations/MigrationService.js';
import type { IPersona } from '../personas/Persona.js';
import Resolver from '../resolver/Resolver.js';
import type { ITimeline } from '../timelines/Timeline.js';
import type User from '../user/User.js';
import type { IView } from '../views/View.js';
import type { IWorkflow } from '../workflows/Workflow.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';

/**
 * @file A description cleared in a designer leaves the yml, for every config type a designer saves
 * with one: timeline, form, display, dashboard, persona, field widget, view, asset type, workflow,
 * bundle and entity. Each runs through its designer's path, the type's resolver (a PUT of the whole
 * document), into a real MigrationService and ConfigMigrationAdapter on a temp tree, from which a
 * reload of its service reads back what the saves wrote. A save that does not send the description
 * keeps it; one that clears it to null, or to an empty text, deletes the key from the yml, and the
 * service holds no text any more; the same save again is classified 'unchanged', so it writes
 * nothing; and after a reload the description stays gone.
 */

type MigrationCall = Parameters<MigrationService['createAndApplyMigration']>;

/** The bundle every case files its documents under. */
const BUNDLE_NAME = 'dc';

/** One config type with a description, saved the way its designer saves it. */
interface IDescriptionCase {
    type: string;
    /** The yml the create writes, relative to the tree. */
    file: string;
    /** What the designer creates, its description set. */
    document: (context: { bundle: string; entity: string }) => IValues;
    create: (document: IValues, user: User) => Promise<{ _hid?: unknown }>;
    update: (hid: string, body: IValues, user: User) => Promise<unknown>;
}

const CASES: Array<IDescriptionCase> = [
    {
        type: 'timeline',
        file: `${BUNDLE_NAME}/timelines/parcels.timeline.yml`,
        document: ({ bundle, entity }) => ({ type: 'timeline', bundle, name: 'parcels', label: 'Parcels', target: entity }),
        create: (document, user) => TimelineResolver.getInstance().createTimeline(document as ITimeline, user, 'test'),
        update: (hid, body, user) => TimelineResolver.getInstance().updateTimeline(hid, body as Partial<ITimeline>, user, 'test'),
    },
    {
        type: 'form',
        file: `${BUNDLE_NAME}/forms/parcels.form.yml`,
        document: ({ bundle, entity }) => ({ type: 'form', bundle, name: 'parcels', label: 'Parcels', entity }),
        create: (document, user) => FormResolver.getInstance().createForm(document as IForm, user, 'test'),
        update: (hid, body, user) => FormResolver.getInstance().updateForm(hid, body as Partial<IForm>, user, 'test'),
    },
    {
        type: 'display',
        file: `${BUNDLE_NAME}/displays/parcels.display.yml`,
        document: ({ bundle, entity }) => ({ type: 'display', bundle, name: 'parcels', label: 'Parcels', entity }),
        create: (document, user) => DisplayResolver.getInstance().createDisplay(document as IDisplay, user, 'test'),
        update: (hid, body, user) => DisplayResolver.getInstance().updateDisplay(hid, body as Partial<IDisplay>, user, 'test'),
    },
    {
        type: 'dashboard',
        file: `${BUNDLE_NAME}/dashboards/parcels.dashboard.yml`,
        document: ({ bundle }) => ({ type: 'dashboard', bundle, name: 'parcels', label: 'Parcels' }),
        create: (document, user) => DashboardResolver.getInstance().createDashboard(document as IDashboard, user, 'test'),
        update: (hid, body, user) => DashboardResolver.getInstance().updateDashboard(hid, body as Partial<IDashboard>, user, 'test'),
    },
    {
        type: 'persona',
        file: `${BUNDLE_NAME}/personas/parcels.persona.yml`,
        // The root menu of the system's default persona.
        document: ({ bundle }) => ({ type: 'persona', bundle, name: 'parcels', label: 'Parcels', icon: 'inventory', color: 'primary', primaryMenu: 'Menu.6058c25d2b7824c9382005c7' }),
        create: (document, user) => PersonaResolver.getInstance().createPersona(document as IPersona, user),
        update: (hid, body, user) => PersonaResolver.getInstance().updatePersona(hid, body as Partial<IPersona>, user),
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
        update: (hid, body, user) => FieldWidgetResolver.getInstance().updateFieldWidget(hid, body as Partial<IFieldWidget>, user, 'test'),
    },
    {
        type: 'view',
        file: `${BUNDLE_NAME}/views/parcels.view.yml`,
        document: ({ bundle, entity }) => ({ type: 'view', bundle, name: 'parcels', label: 'Parcels', entity }),
        create: (document, user) => ViewResolver.getInstance().createView(document as IView, user, 'test'),
        update: (hid, body, user) => ViewResolver.getInstance().updateView(hid, body as Partial<IView>, user, 'test'),
    },
    {
        type: 'assetType',
        file: `${BUNDLE_NAME}/assetTypes/parcels.assetType.yml`,
        document: ({ bundle }) => ({ type: 'assetType', bundle, name: 'parcels', label: 'Parcels', allowed: { extensions: ['pdf'] } }),
        create: (document, user) => AssetTypeResolver.getInstance().createAssetType(document as IAssetType, user, 'test'),
        update: (hid, body, user) => AssetTypeResolver.getInstance().updateAssetType(hid, body as Partial<IAssetType>, user, 'test'),
    },
    {
        type: 'workflow',
        file: `${BUNDLE_NAME}/workflows/parcels.workflow.yml`,
        document: ({ bundle }) => ({ type: 'workflow', bundle, name: 'parcels', label: 'Parcels' }),
        create: (document, user) => WorkflowResolver.getInstance().createWorkflow(document as IWorkflow, user, 'test'),
        update: (hid, body, user) => WorkflowResolver.getInstance().updateWorkflow(hid, body as Partial<IWorkflow>, user, 'test'),
    },
    {
        type: 'bundle',
        file: 'parcels/parcels.bundle.yml',
        document: () => ({ type: 'bundle', name: 'parcels', label: 'Parcels' }),
        create: (document, user) => BundleResolver.getInstance().createBundle(document as IBundle, user),
        update: (hid, body, user) => BundleResolver.getInstance().updateBundle(hid, body as Partial<IBundle>, user),
    },
    {
        type: 'entity',
        file: `${BUNDLE_NAME}/entities/parcel.entity.yml`,
        document: ({ bundle }) => ({ type: 'entity', bundle, name: 'parcel', label: 'Parcel', fields: {} }),
        create: (document, user) => EntityResolver.getInstance().createEntity(document as IEntity, user),
        update: (hid, body, user) => EntityResolver.getInstance().updateEntity(hid, body as Partial<IEntity>, user),
    },
];


describe('a description cleared in a designer leaves the yml, for every config type a designer saves with one', () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: BUNDLE_NAME });
    const registry = ConfigTypeRegistry.getInstance();
    let root: string;
    let mockedMigrations: MigrationService;
    /** Per save, how the executor classifies its ensure operations, before they run. */
    let kinds: Array<string>;
    let restoreLog: () => void = () => undefined;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        await test.beforeAll();
        const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        restoreLog = () => log.mockRestore();
    });
    afterAll(async () => {
        restoreLog();
        await test.afterAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
        root = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-description-clear-'));
        // The bundle as the configuration holds it, so a writer looking it up by name finds its hid.
        await writeTree(root, { [`${BUNDLE_NAME}/${BUNDLE_NAME}.bundle.yml`]: yaml.dump(bundle) });

        mockedMigrations = MigrationService.getInstance();
        Reflect.set(MigrationService, 'instance', undefined);
        const migrations = MigrationService.getInstance();
        migrations.registerAdapter(new ConfigMigrationAdapter(root));
        kinds = [];
        const createAndApply = migrations.createAndApplyMigration.bind(migrations);
        jest.spyOn(migrations, 'createAndApplyMigration').mockImplementation(async (...call: MigrationCall) => {
            const [, , , operations] = call;
            kinds.push((await migrations.executor.classifyOperations(operations.filter((operation) => operation.action.startsWith('ensure')))).join(','));
            return createAndApply(...call);
        });

        // A reload reads the tree: what the saves wrote over what the test configuration holds.
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementation(async (type: string) => {
            const written = (await readDocuments(root, true)).filter((document) => document.type === type) as Array<IValues>;
            const hids = new Set(written.map((document) => String(document._hid)));
            return [...test.configurations.filter((item) => item.type === type && !hids.has(String(item._hid))), ...written];
        });
    });

    afterEach(async () => {
        Reflect.set(MigrationService, 'instance', mockedMigrations);
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementation(
            async (type: string) => test.configurations.filter((item) => item.type === type),
        );
        Resolver.clearCache();
        await test.afterEach();
        await Fs.promises.rm(root, { recursive: true, force: true });
    });

    async function readYml(file: string): Promise<IValues> {
        return yaml.load(await Fs.promises.readFile(Path.join(root, file), 'utf-8')) as IValues;
    }

    /** The document as the type's service holds it. */
    async function held(type: string, hid: string): Promise<IValues> {
        const document = await (await registry.runtimeOf(type)).getById(hid);
        if (!document) {
            throw new Error(`${type} ${hid} is not held`);
        }
        return document.cloneValues();
    }


    it.each(CASES)('$type: kept by a save without it, gone for good after a clear to null or to ""', async (c) => {
        const user = test.createUser(ContentGenerator.users.user());
        const context = { bundle: bundle._hid.toString(), entity: SystemConfigurationService.getInstance().getHid('entity', 'system', 'users') };
        const created = await c.create({ ...c.document(context), description: 'Ships parcels' }, user);
        const hid = String(created._hid);
        expect((await readYml(c.file)).description).toBe('Ships parcels');

        // The designer's whole document without a description: the stored one stays.
        await c.update(hid, { ..._.omit(await held(c.type, hid), 'description'), label: 'Kept' }, user);
        expect(await readYml(c.file)).toMatchObject({ label: 'Kept', description: 'Ships parcels' });

        for (const cleared of [null, '']) {
            await c.update(hid, { ...(await held(c.type, hid)), description: 'Ships and tracks parcels' }, user);
            expect((await readYml(c.file)).description).toBe('Ships and tracks parcels');
            kinds = [];

            // The string widget clears to null; an empty text is a clear as well.
            await c.update(hid, { ...(await held(c.type, hid)), description: cleared }, user);
            expect('description' in await readYml(c.file)).toBe(false);
            expect((await held(c.type, hid)).description ?? '').toBe('');

            // The same save again changes nothing, so nothing is written.
            await c.update(hid, { ...(await held(c.type, hid)), description: cleared }, user);
            expect(kinds).toEqual(['update', 'unchanged']);
            expect('description' in await readYml(c.file)).toBe(false);

            await (await registry.runtimeOf(c.type)).reload?.();
            expect('description' in await held(c.type, hid)).toBe(false);
            expect(await readYml(c.file)).toMatchObject({ label: 'Kept' });
        }
    });
});
