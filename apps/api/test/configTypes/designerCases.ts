import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import ConfigurationGenerator from '../ConfigurationGenerator.js';
import ContentGenerator from '../ContentGenerator.js';
import TestSetup from '../TestSetup.js';
import { readDocuments, readTree, tempBase, writeTree, type TreeFiles } from '../configTree/treeFiles.js';
import AssetTypeResolver from '../../src/resolvers/AssetTypeResolver.js';
import BundleResolver from '../../src/resolvers/BundleResolver.js';
import DashboardResolver from '../../src/resolvers/DashboardResolver.js';
import DisplayResolver from '../../src/resolvers/DisplayResolver.js';
import EntityResolver from '../../src/resolvers/EntityResolver.js';
import FieldResolver from '../../src/resolvers/FieldResolver.js';
import FieldWidgetResolver from '../../src/resolvers/FieldWidgetResolver.js';
import FormResolver from '../../src/resolvers/FormResolver.js';
import LayoutResolver from '../../src/resolvers/LayoutResolver.js';
import MenuResolver from '../../src/resolvers/MenuResolver.js';
import PersonaResolver from '../../src/resolvers/PersonaResolver.js';
import TimelineResolver from '../../src/resolvers/TimelineResolver.js';
import ViewResolver from '../../src/resolvers/ViewResolver.js';
import WorkflowResolver from '../../src/resolvers/WorkflowResolver.js';
import type { IAssetType } from '../../src/system/assetTypes/AssetType.js';
import type { IBundle } from '../../src/system/bundles/Bundle.js';
import ConfigTypeRegistry from '../../src/system/configTypes/ConfigTypeRegistry.js';
import type { IConfigTypeRuntime } from '../../src/system/configTypes/defineConfigType.js';
import SystemConfigurationService from '../../src/system/configurations/SystemConfigurationService.js';
import type { IDashboard } from '../../src/system/dashboards/Dashboard.js';
import type { IDisplay } from '../../src/system/displays/Display.js';
import type { IEntity } from '../../src/system/entities/Entity.js';
import type { IValues } from '../../src/system/fields/BaseCollection.js';
import type { IField } from '../../src/system/fields/Field.js';
import type { IFieldWidget } from '../../src/system/fieldWidgets/FieldWidget.js';
import type { IForm } from '../../src/system/forms/Form.js';
import type { ILayout } from '../../src/system/layout/Layout.js';
import type { IMenu } from '../../src/system/menu/Menu.js';
import ConfigMigrationAdapter from '../../src/system/migrations/ConfigMigrationAdapter.js';
import MigrationService from '../../src/system/migrations/MigrationService.js';
import type { IPersona } from '../../src/system/personas/Persona.js';
import Resolver from '../../src/system/resolver/Resolver.js';
import type { ITimeline } from '../../src/system/timelines/Timeline.js';
import type User from '../../src/system/user/User.js';
import type { IView } from '../../src/system/views/View.js';
import type { IWorkflow } from '../../src/system/workflows/Workflow.js';

/**
 * @file The config types a designer saves, each the way its designer saves it: through the
 * resolver of the type, a create and a PUT of the whole document. DESIGNER_CASES holds one case
 * per type: timeline, form, display, dashboard, persona, field widget, view, asset type, workflow,
 * bundle, entity, menu, layout and field. An embedded layout, a widget type and a counter have no
 * designer save, so they have no case.
 *
 * `useDesignerTree` is the harness the cases run on. It boots the system once (TestSetup) and gives
 * every test a fresh configuration tree in the OS temp folder that holds the bundle of the cases.
 * A save runs into a real MigrationService and ConfigMigrationAdapter on that tree, and a reload of
 * a service reads back what the saves wrote. After a test, every service the test saved to, read or
 * reloaded is reloaded without the tree, so the next test starts without its documents, also after
 * a test that failed. It registers its jest hooks where it is called, so a spec calls it inside its
 * own `describe`. ConfigurationDAO.set stays the mock of TestSetup: a load that writes a document
 * back shows as a call of it and writes no file.
 */

type MigrationCall = Parameters<MigrationService['createAndApplyMigration']>;

/** The bundle every case files its documents under. */
export const DESIGNER_BUNDLE = 'dc';

/** What a case needs to build its document: the hid of the bundle and of an entity that is loaded. */
export interface IDesignerContext {
    bundle: string;
    entity: string;
}

/** One config type, saved the way its designer saves it. */
export interface IDesignerCase {
    type: string;
    /** The yml the create writes, relative to the tree. */
    file: string;
    /** What the designer creates. */
    document: (context: IDesignerContext) => IValues;
    create: (document: IValues, user: User) => Promise<{ _hid?: unknown }>;
    update: (hid: string, body: IValues, user: User) => Promise<unknown>;
}

export const DESIGNER_CASES: ReadonlyArray<IDesignerCase> = [
    {
        type: 'timeline',
        file: `${DESIGNER_BUNDLE}/timelines/parcels.timeline.yml`,
        document: ({ bundle, entity }) => ({ type: 'timeline', bundle, name: 'parcels', label: 'Parcels', target: entity }),
        create: (document, user) => TimelineResolver.getInstance().createTimeline(document as ITimeline, user, 'test'),
        update: (hid, body, user) => TimelineResolver.getInstance().updateTimeline(hid, body as Partial<ITimeline>, user, 'test'),
    },
    {
        type: 'form',
        file: `${DESIGNER_BUNDLE}/forms/parcels.form.yml`,
        document: ({ bundle, entity }) => ({ type: 'form', bundle, name: 'parcels', label: 'Parcels', entity }),
        create: (document, user) => FormResolver.getInstance().createForm(document as IForm, user, 'test'),
        update: (hid, body, user) => FormResolver.getInstance().updateForm(hid, body as Partial<IForm>, user, 'test'),
    },
    {
        type: 'display',
        file: `${DESIGNER_BUNDLE}/displays/parcels.display.yml`,
        document: ({ bundle, entity }) => ({ type: 'display', bundle, name: 'parcels', label: 'Parcels', entity }),
        create: (document, user) => DisplayResolver.getInstance().createDisplay(document as IDisplay, user, 'test'),
        update: (hid, body, user) => DisplayResolver.getInstance().updateDisplay(hid, body as Partial<IDisplay>, user, 'test'),
    },
    {
        type: 'dashboard',
        file: `${DESIGNER_BUNDLE}/dashboards/parcels.dashboard.yml`,
        document: ({ bundle }) => ({ type: 'dashboard', bundle, name: 'parcels', label: 'Parcels' }),
        create: (document, user) => DashboardResolver.getInstance().createDashboard(document as IDashboard, user, 'test'),
        update: (hid, body, user) => DashboardResolver.getInstance().updateDashboard(hid, body as Partial<IDashboard>, user, 'test'),
    },
    {
        type: 'persona',
        file: `${DESIGNER_BUNDLE}/personas/parcels.persona.yml`,
        // The root menu of the system's default persona.
        document: ({ bundle }) => ({ type: 'persona', bundle, name: 'parcels', label: 'Parcels', icon: 'inventory', color: 'primary', primaryMenu: 'Menu.6058c25d2b7824c9382005c7' }),
        create: (document, user) => PersonaResolver.getInstance().createPersona(document as IPersona, user),
        update: (hid, body, user) => PersonaResolver.getInstance().updatePersona(hid, body as Partial<IPersona>, user),
    },
    {
        type: 'fieldWidget',
        file: `${DESIGNER_BUNDLE}/fieldWidgets/parcels.fieldWidget.yml`,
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
        file: `${DESIGNER_BUNDLE}/views/parcels.view.yml`,
        document: ({ bundle, entity }) => ({ type: 'view', bundle, name: 'parcels', label: 'Parcels', entity }),
        create: (document, user) => ViewResolver.getInstance().createView(document as IView, user, 'test'),
        update: (hid, body, user) => ViewResolver.getInstance().updateView(hid, body as Partial<IView>, user, 'test'),
    },
    {
        type: 'assetType',
        file: `${DESIGNER_BUNDLE}/assetTypes/parcels.assetType.yml`,
        document: ({ bundle }) => ({ type: 'assetType', bundle, name: 'parcels', label: 'Parcels', allowed: { extensions: ['pdf'] } }),
        create: (document, user) => AssetTypeResolver.getInstance().createAssetType(document as IAssetType, user, 'test'),
        update: (hid, body, user) => AssetTypeResolver.getInstance().updateAssetType(hid, body as Partial<IAssetType>, user, 'test'),
    },
    {
        type: 'workflow',
        file: `${DESIGNER_BUNDLE}/workflows/parcels.workflow.yml`,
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
        file: `${DESIGNER_BUNDLE}/entities/parcel.entity.yml`,
        document: ({ bundle }) => ({ type: 'entity', bundle, name: 'parcel', label: 'Parcel', fields: {} }),
        create: (document, user) => EntityResolver.getInstance().createEntity(document as IEntity, user),
        update: (hid, body, user) => EntityResolver.getInstance().updateEntity(hid, body as Partial<IEntity>, user),
    },
    {
        type: 'menu',
        file: `${DESIGNER_BUNDLE}/menus/parcels.menu.yml`,
        document: ({ bundle }) => ({ type: 'menu', bundle, name: 'parcels', label: 'Parcels', action: { custom: 'parcels' } }),
        create: (document, user) => MenuResolver.getInstance().createMenu(document as IMenu, user),
        update: (hid, body, user) => MenuResolver.getInstance().updateMenu(hid, body as Partial<IMenu>, user),
    },
    {
        type: 'layout',
        file: `${DESIGNER_BUNDLE}/layouts/parcels.layout.yml`,
        document: ({ bundle }) => ({
            type: 'layout', bundle, name: 'parcels', label: 'Parcels', root: { id: 'root-region', layout: 'stack', elements: [{ slot: { id: 'slot-top' } }] },
        }),
        create: (document, user) => LayoutResolver.getInstance().createLayout(document as ILayout, user, 'test'),
        update: (hid, body, user) => LayoutResolver.getInstance().updateLayout(hid, body as Partial<ILayout>, user, 'test'),
    },
    {
        type: 'field',
        file: `${DESIGNER_BUNDLE}/fields/parcels.field.yml`,
        document: ({ bundle }) => ({ type: 'field', fieldType: 'string', bundle, name: 'parcels', label: 'Parcels' }),
        create: (document, user) => FieldResolver.getInstance().createField(document as IField, user, 'test'),
        update: (hid, body, user) => FieldResolver.getInstance().updateField(hid, body as Partial<IField>, user, 'test'),
    },
];

/** The case of a type. A type without one fails loud, so a spec that names its types stays in step with the table. */
export function designerCase(type: string): IDesignerCase {
    const found = DESIGNER_CASES.find((candidate) => candidate.type === type);
    if (!found) {
        throw new Error(`DESIGNER_CASES of test/configTypes/designerCases.ts holds no case of "${type}"`);
    }
    return found;
}


/** What `useDesignerTree` hands to a spec. */
export interface IDesignerTree {
    test: TestSetup;
    /** The bundle of the cases as the configuration holds it. */
    bundle: IBundle;
    /** The root of the tree of the running test. */
    root: () => string;
    /** A user who may save every type. */
    user: () => User;
    /** What a case builds its document from. */
    context: () => IDesignerContext;
    /**
     * Per save since the last call, how the executor classified its ensure operations before they
     * ran. A save without an ensure operation shows as an empty text.
     */
    takeKinds: () => Array<string>;
    /** Writes files into the tree, by path relative to its root. */
    write: (files: TreeFiles) => Promise<void>;
    /** Deletes a file of the tree. */
    remove: (file: string) => Promise<void>;
    /** The paths of every file of the tree, sorted. */
    paths: () => Promise<Array<string>>;
    /** A file of the tree as it is, byte for byte. */
    read: (file: string) => Promise<string>;
    /** The one document of a yml of the tree. */
    readYml: (file: string) => Promise<IValues>;
    /** The document as the service of its type holds it. */
    held: (type: string, hid: string) => Promise<IValues>;
    /** Reloads the service of a type from the tree. */
    reload: (type: string) => Promise<void>;
}

/**
 * The harness of the designer cases, for the `describe` it is called in. `prefix` names the temp
 * folder of a test.
 */
export function useDesignerTree(prefix: string): IDesignerTree {
    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: DESIGNER_BUNDLE });
    const registry = ConfigTypeRegistry.getInstance();
    let root = '';
    let mockedMigrations: MigrationService | undefined;
    const kinds: Array<string> = [];
    /** The types a test saved, read or reloaded. Their services drop its documents after it. */
    const used = new Set<string>();
    let restoreLog: () => void = () => undefined;

    async function runtimeOf(type: string): Promise<IConfigTypeRuntime> {
        used.add(type);
        return registry.runtimeOf(type);
    }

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
        root = await Fs.promises.mkdtemp(Path.join(tempBase(), prefix));
        // The bundle as the configuration holds it, so a writer looking it up by name finds its hid.
        await writeTree(root, { [`${DESIGNER_BUNDLE}/${DESIGNER_BUNDLE}.bundle.yml`]: yaml.dump(bundle) });

        mockedMigrations = MigrationService.getInstance();
        Reflect.set(MigrationService, 'instance', undefined);
        const migrations = MigrationService.getInstance();
        migrations.registerAdapter(new ConfigMigrationAdapter(root));
        kinds.length = 0;
        const createAndApply = migrations.createAndApplyMigration.bind(migrations);
        jest.spyOn(migrations, 'createAndApplyMigration').mockImplementation(async (...call: MigrationCall) => {
            const [, , , operations] = call;
            // A save of a type leaves its document in the service of the type, also when the test fails right after it.
            for (const operation of operations) {
                const saved = registry.operationFor(operation.action)?.descriptor.type;
                if (saved) {
                    used.add(saved);
                }
            }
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
        try {
            // A service keeps what a test created. Reloaded without the tree, it holds the test configuration only again.
            for (const type of used) {
                await (await registry.runtimeOf(type)).reload?.();
            }
        } finally {
            used.clear();
            Resolver.clearCache();
            await test.afterEach();
            await Fs.promises.rm(root, { recursive: true, force: true });
        }
    });

    return {
        test,
        bundle,
        root: () => root,
        user: () => test.createUser(ContentGenerator.users.user()),
        context: () => ({ bundle: bundle._hid.toString(), entity: SystemConfigurationService.getInstance().getHid('entity', 'system', 'users') }),
        takeKinds: () => kinds.splice(0),
        write: (files) => writeTree(root, files),
        remove: (file) => Fs.promises.rm(Path.join(root, file)),
        paths: async () => [...(await readTree(root)).keys()],
        read: (file) => Fs.promises.readFile(Path.join(root, file), 'utf-8'),
        readYml: async (file) => yaml.load(await Fs.promises.readFile(Path.join(root, file), 'utf-8')) as IValues,
        held: async (type, hid) => {
            const document = await (await runtimeOf(type)).getById(hid);
            if (!document) {
                throw new Error(`${type} ${hid} is not held`);
            }
            return document.cloneValues();
        },
        reload: async (type) => {
            await (await runtimeOf(type)).reload?.();
        },
    };
}
