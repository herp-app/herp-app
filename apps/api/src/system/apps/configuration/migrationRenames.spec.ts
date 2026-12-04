import type { IAppMigration, IMigrationOperation } from 'herp-types';
import { BILLING, HIDS, MASTERDATA, SAFETY, TRACKING } from '../../../../test/delivery/featurePackage.js';
import { namesAfterRenames, renamesOfRun, type IConfigurationRename } from './migrationRenames.js';

/**
 * @file Specs of the renames an update runs before its configuration (migrationRenames): which
 * renameField and renameEntity operations the migrations of a run execute (the range and the
 * features of the run, as applyAppMigrations selects them), and the name each document of the
 * instance has once they ran, in their order.
 */

/** A migration of the bundle safety with these operations. */
function migration(version: string, operations: IAppMigration['operations'], feature?: string): IAppMigration {
    return { bundle: 'safety', version, label: `${version} ${operations.map((operation) => operation.action).join(' ')}`, operations, ...feature === undefined ? {} : { feature } };
}

const RENAME_NOTE: IMigrationOperation = { action: 'renameField', params: { entity: 'order', bundle: 'safety', from: 'note', to: 'remark' } };
const RENAME_ORDER: IMigrationOperation = { action: 'renameEntity', params: { bundle: 'safety', from: 'order', to: 'purchase' } };
const NO_FEATURES: ReadonlySet<string> = new Set();

/** The instance: the bundles safety and masterdata, the entity order of safety with its field note. */
function instance(): Array<Record<string, unknown>> {
    return [
        { _hid: SAFETY, type: 'bundle', name: 'safety' },
        { _hid: MASTERDATA, type: 'bundle', name: 'masterdata' },
        { _hid: HIDS.order, type: 'entity', bundle: SAFETY, name: 'order', fields: { note: HIDS.note } },
        { _hid: HIDS.note, type: 'field', bundle: SAFETY, name: 'note', fieldType: 'string' },
        { _hid: HIDS.ordersMenu, type: 'menu', bundle: SAFETY, name: 'order' },
    ];
}

/** The changed names of the instance after these renames, as `<type> <hid>: <name>`. */
function renamed(renames: ReadonlyArray<IConfigurationRename>, documents = instance()): Array<string> {
    return [...namesAfterRenames(renames, documents)].map(([document, name]) => `${String(document.type)} ${String(document._hid)}: ${name}`);
}

describe('renamesOfRun', () => {
    it('lists the renames of the migrations in the range, in the order they run', () => {
        const migrations = [
            migration('1.2.0', [RENAME_NOTE]),
            migration('1.1.5', [RENAME_ORDER, { action: 'setDefault', params: { entity: 'purchase', bundle: 'safety', name: 'note', default: '-' } }]),
        ];

        expect(renamesOfRun(migrations, { from: '1.1.0', to: '1.2.0' }, NO_FEATURES)).toEqual([
            { action: 'renameEntity', bundle: 'safety', from: 'order', to: 'purchase' },
            { action: 'renameField', bundle: 'safety', entity: 'order', from: 'note', to: 'remark' },
        ]);
    });

    it('leaves out a rename below or above the range, of an unusable version, and of a fresh install', () => {
        const migrations = [migration('1.1.0', [RENAME_NOTE]), migration('1.3.0', [RENAME_ORDER]), migration('v2', [RENAME_ORDER])];

        expect(renamesOfRun(migrations, { from: '1.1.0', to: '1.2.0' }, NO_FEATURES)).toEqual([]);
        expect(renamesOfRun(migrations, { to: '1.3.0' }, NO_FEATURES)).toEqual([]);
        expect(renamesOfRun(undefined, { from: '1.1.0', to: '1.2.0' }, NO_FEATURES)).toEqual([]);
    });

    it('lists the rename of a feature only when the feature is one whose migrations the run runs', () => {
        const migrations = [migration('1.2.0', [RENAME_NOTE], TRACKING)];

        expect(renamesOfRun(migrations, { from: '1.1.0', to: '1.2.0' }, new Set([BILLING]))).toEqual([]);
        expect(renamesOfRun(migrations, { from: '1.1.0', to: '1.2.0' }, new Set([TRACKING]))).toEqual([
            { action: 'renameField', bundle: 'safety', entity: 'order', from: 'note', to: 'remark' },
        ]);
    });

    it('takes the name of a renameEntity without from, as the operation does', () => {
        const migrations = [migration('1.2.0', [{ action: 'renameEntity', params: { bundle: 'safety', name: 'order', to: 'purchase' } }])];

        expect(renamesOfRun(migrations, { from: '1.1.0', to: '1.2.0' }, NO_FEATURES)).toEqual([
            { action: 'renameEntity', bundle: 'safety', from: 'order', to: 'purchase' },
        ]);
    });
});

describe('namesAfterRenames', () => {
    it('renames an entity of the bundle the operation names, and nothing of another type', () => {
        expect(renamed([{ action: 'renameEntity', bundle: 'safety', from: 'order', to: 'purchase' }])).toEqual([`entity ${HIDS.order}: purchase`]);
        expect(renamed([{ action: 'renameEntity', bundle: 'masterdata', from: 'order', to: 'purchase' }])).toEqual([]);
    });

    it('renames the field an entity of the named bundle holds under the key `from`', () => {
        expect(renamed([{ action: 'renameField', bundle: 'safety', entity: 'order', from: 'note', to: 'remark' }])).toEqual([`field ${HIDS.note}: remark`]);
        expect(renamed([{ action: 'renameField', bundle: 'masterdata', entity: 'order', from: 'note', to: 'remark' }])).toEqual([]);
        expect(renamed([{ action: 'renameField', bundle: 'safety', entity: 'product', from: 'note', to: 'remark' }])).toEqual([]);
    });

    it('takes the field by its key, also when the field is named otherwise', () => {
        const documents = instance().map((document) => (document._hid === HIDS.note ? { ...document, name: 'comment' } : document));

        expect(renamed([{ action: 'renameField', bundle: 'safety', entity: 'order', from: 'note', to: 'remark' }], documents)).toEqual([`field ${HIDS.note}: remark`]);
        expect(renamed([{ action: 'renameField', bundle: 'safety', entity: 'order', from: 'comment', to: 'remark' }], documents)).toEqual([]);
    });

    it('follows renames in their order: the entity first, then the key on its new name', () => {
        const renames: Array<IConfigurationRename> = [
            { action: 'renameEntity', bundle: 'safety', from: 'order', to: 'purchase' },
            { action: 'renameField', bundle: 'safety', entity: 'purchase', from: 'note', to: 'remark' },
            { action: 'renameField', bundle: 'safety', entity: 'purchase', from: 'remark', to: 'comment' },
        ];

        expect(renamed(renames)).toEqual([`entity ${HIDS.order}: purchase`, `field ${HIDS.note}: comment`]);
        // The other way round, the key renames name an entity that is not there yet.
        expect(renamed([...renames].reverse())).toEqual([`entity ${HIDS.order}: purchase`]);
    });

    it('leaves a document marked deleted alone', () => {
        const documents = instance().map((document) => (document._hid === HIDS.order ? { ...document, deleted: true } : document));

        expect(renamed([{ action: 'renameEntity', bundle: 'safety', from: 'order', to: 'purchase' }], documents)).toEqual([]);
    });
});
