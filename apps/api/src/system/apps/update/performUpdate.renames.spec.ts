import { jest } from '@jest/globals';
import * as yaml from 'js-yaml';
import type { IAppMigration, MigrationAction } from 'herp-types';
import type { IAppFile } from 'herp-types/app';
import {
    addApp, isolateAppService, packageImage, registerOnCandidate, setupApps, stubInstallUsers, trackerOnlyStub, useAppDataPath, useFakeRuntime,
} from '../../../../test/appsHarness.js';
import { FIXTURE_BUNDLE } from '../../../../test/configTree/configTree.js';
import { useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { HIDS, SAFETY, masterdataSeed } from '../../../../test/delivery/featurePackage.js';
import MigrationService from '../../migrations/MigrationService.js';
import type AppService from '../AppService.js';

/**
 * @file Spec of an update that renames a document it delivers, at AppService level, with a package
 * without features. The package ships the new name in config/ under the same hid, and a
 * renameField or renameEntity migration in the range of the update. The validation lets the held
 * document pass, the migration renames it, and the configuration finds it under its new name. A
 * rename the update does not run (outside the range, of another bundle) leaves the hid refused.
 * The migrations run their operations on the delivery tree for real; the tracker is a stub.
 */

/** The name a field, entity or migration has in each version of the package. */
interface IRenamingVersion {
    version: string;
    entity: string;
    field: string;
    migrations?: Array<IAppMigration>;
}

/** The configuration of the package: the bundle, an entity with one field, and that field. */
function configOf(shipped: IRenamingVersion): Array<IAppFile> {
    const documents: Record<string, Record<string, unknown>> = {
        [`${FIXTURE_BUNDLE}.bundle.yml`]: { _hid: SAFETY, type: 'bundle', name: FIXTURE_BUNDLE, label: 'Safety net' },
        [`entities/${shipped.entity}.entity.yml`]: { _hid: HIDS.order, type: 'entity', bundle: SAFETY, name: shipped.entity, label: 'Order', fields: { [shipped.field]: HIDS.note } },
        [`fields/${shipped.field}.field.yml`]: { _hid: HIDS.note, type: 'field', bundle: SAFETY, fieldType: 'string', name: shipped.field, label: 'Note' },
    };
    return Object.entries(documents).map(([name, document]) => ({ name, content: yaml.dump(document) }));
}

/** A migration of the package in the bundle safety. */
function migration(version: string, action: MigrationAction, params: Record<string, unknown>): IAppMigration {
    return { bundle: FIXTURE_BUNDLE, version, label: `${action} ${version}`, operations: [{ action, params }] };
}

/** The line of a document whose hid this instance holds under another name. */
function heldAs(document: string, hid: string, type: string, name: string): string {
    return `${document}: ${hid} is ${type} "${name}" of bundle ${SAFETY} on this instance — a delivery never renames or moves a document`;
}

describe('an update that renames a document it delivers, without features', () => {
    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath({ updateConfirmTimeoutMs: 3000 });
    stubInstallUsers(test);
    const tree = useDeliveryTree('rename-update', { test });

    let tracker: ReturnType<typeof trackerOnlyStub>;
    /** The labels of the app migrations that ran, in their order. */
    let migrated: Array<string>;
    let restoreMigrations: () => void = () => undefined;

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
        tracker = trackerOnlyStub();
        migrated = [];
        // Each migration runs its operations on the tree, as createAndApplyMigration does it.
        const configured = jest.spyOn(MigrationService.getInstance(), 'createAndApplyMigration').mockImplementation(async (_bundle, _source, label, operations) => {
            migrated.push(label);
            await MigrationService.getInstance().applyConfigurationOperations(operations);
            return null;
        });
        restoreMigrations = () => configured.mockRestore();
    });

    afterEach(() => {
        restoreMigrations();
        tracker.restore();
    });

    /** Fill the image with a version of the package. */
    function image(shipped: IRenamingVersion): void {
        const migrations = (shipped.migrations ?? []).map((shippedMigration, index) => ({
            name: `000${index + 1}__${shippedMigration.label.replace(/\W+/g, '-')}.migration.yml`,
            content: yaml.dump(shippedMigration),
        }));
        packageImage(getRuntime(), { bundle: SAFETY, version: shipped.version }, { config: configOf(shipped), ...migrations.length ? { migrations } : {} });
    }

    /** Add version 1.1.0 (entity order, field note) and install it the way an operator does. */
    async function installedV1(): Promise<{ app: AppService; id: string }> {
        image({ version: '1.1.0', entity: 'order', field: 'note' });
        const { app, id } = await addApp(getRuntime(), { package: false });
        await app.getInstallInfo(id);
        await app.installApp(id);
        await tree.reload();
        return { app, id };
    }

    /** Put version 1.2.0 into the image, review it, and play its candidate coming up. */
    async function reviewed(app: AppService, id: string, shipped: Omit<IRenamingVersion, 'version'>): Promise<void> {
        image({ version: '1.2.0', ...shipped });
        registerOnCandidate(getRuntime(), app, '1.2.0', { bundle: SAFETY });
        await app.getUpdateInfo(id);
    }

    /** Every document of the tree with this hid, as `<type> <name>`. */
    async function heldUnder(hid: string): Promise<Array<string>> {
        const documents = [...(await tree.files()).values()].map((content) => yaml.load(content) as Record<string, unknown>);
        return documents.filter((document) => document._hid === hid).map((document) => `${String(document.type)} ${String(document.name)}`);
    }

    /** The fields of the entity with the hid of order, as the tree holds them. */
    async function orderFields(): Promise<unknown> {
        const documents = [...(await tree.files()).values()].map((content) => yaml.load(content) as Record<string, unknown>);
        return documents.find((document) => document._hid === HIDS.order)?.fields;
    }

    it('runs a renameField of its range first, then delivers the field under its new name', async () => {
        const { app, id } = await installedV1();
        await reviewed(app, id, {
            entity: 'order',
            field: 'remark',
            migrations: [migration('1.2.0', 'renameField', { entity: 'order', bundle: FIXTURE_BUNDLE, from: 'note', to: 'remark' })],
        });

        await app.updateApp(id);

        expect(migrated).toEqual(['renameField 1.2.0']);
        expect(app.getAppById(id)?.values.installedVersion).toBe('1.2.0');
        expect(await heldUnder(HIDS.note)).toEqual(['field remark']);
        expect(await orderFields()).toEqual({ remark: HIDS.note });
    });

    it('runs a renameEntity of its range first, then delivers the entity under its new name', async () => {
        const { app, id } = await installedV1();
        await reviewed(app, id, {
            entity: 'purchase',
            field: 'note',
            migrations: [migration('1.2.0', 'renameEntity', { bundle: FIXTURE_BUNDLE, from: 'order', to: 'purchase' })],
        });

        await app.updateApp(id);

        expect(migrated).toEqual(['renameEntity 1.2.0']);
        expect(app.getAppById(id)?.values.installedVersion).toBe('1.2.0');
        expect(await heldUnder(HIDS.order)).toEqual(['entity purchase']);
    });

    it('follows a rename of the entity and then of the key of its field across two versions of the range', async () => {
        const { app, id } = await installedV1();
        await reviewed(app, id, {
            entity: 'purchase',
            field: 'remark',
            migrations: [
                migration('1.1.5', 'renameEntity', { bundle: FIXTURE_BUNDLE, from: 'order', to: 'purchase' }),
                migration('1.2.0', 'renameField', { entity: 'purchase', bundle: FIXTURE_BUNDLE, from: 'note', to: 'remark' }),
            ],
        });

        await app.updateApp(id);

        expect(migrated).toEqual(['renameEntity 1.1.5', 'renameField 1.2.0']);
        expect(await heldUnder(HIDS.order)).toEqual(['entity purchase']);
        expect(await heldUnder(HIDS.note)).toEqual(['field remark']);
        expect(await orderFields()).toEqual({ remark: HIDS.note });
    });

    it('refuses the renamed field when its rename lies below the range, and runs nothing', async () => {
        const { app, id } = await installedV1();
        await reviewed(app, id, {
            entity: 'order',
            field: 'remark',
            migrations: [migration('1.1.0', 'renameField', { entity: 'order', bundle: FIXTURE_BUNDLE, from: 'note', to: 'remark' })],
        });

        await expect(app.updateApp(id)).rejects.toThrow(heldAs('field "remark"', HIDS.note, 'field', 'note'));

        expect(migrated).toEqual([]);
        expect(app.getAppById(id)?.values.installedVersion).toBe('1.1.0');
        expect(await heldUnder(HIDS.note)).toEqual(['field note']);
    });

    it('refuses the renamed field when the rename of its range names the entity of another bundle', async () => {
        const { app, id } = await installedV1();
        await reviewed(app, id, {
            entity: 'order',
            field: 'remark',
            migrations: [migration('1.2.0', 'renameField', { entity: 'order', bundle: 'masterdata', from: 'note', to: 'remark' })],
        });

        await expect(app.updateApp(id)).rejects.toThrow(heldAs('field "remark"', HIDS.note, 'field', 'note'));

        expect(migrated).toEqual([]);
        expect(app.getAppById(id)?.values.installedVersion).toBe('1.1.0');
    });

    it('refuses an entity renamed by a renameField, which renames no entity', async () => {
        const { app, id } = await installedV1();
        await reviewed(app, id, {
            entity: 'purchase',
            field: 'note',
            migrations: [migration('1.2.0', 'renameField', { entity: 'order', bundle: FIXTURE_BUNDLE, from: 'order', to: 'purchase' })],
        });

        await expect(app.updateApp(id)).rejects.toThrow(heldAs('entity "purchase"', HIDS.order, 'entity', 'order'));

        expect(migrated).toEqual([]);
    });
});
