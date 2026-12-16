import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import { jest } from '@jest/globals';
import type { IAppMigration, IMigrationOperation } from 'herp-types';
import { installationDataFromManifest, parseManifest, type IAppFile } from 'herp-types/app';
import { FIXTURE_BUNDLE, fixtureHid } from '../../../../test/configTree/configTree.js';
import { DEPOT, DEPOT_APP, DEPOT_APP_HID, LEDGER, dependentPackage } from '../../../../test/delivery/dependentPackage.js';
import {
    otherApps, planInContext, useDeliveryTree, validateMigrationsInScope, type IDeliveringApp, type IOtherAppEntry,
} from '../../../../test/delivery/deliveryHarness.js';
import {
    BILLING, CUSTOMS, FEATURE_APP, HIDS, MASTERDATA, SAFETY, SHIPPING_BUNDLE, SHIPPING_HIDS, TRACKING, featurePackage, masterdataSeed, withRequires,
} from '../../../../test/delivery/featurePackage.js';
import { unitFeatureOf } from '../../features/deliveryUnits.js';
import type { DeliveryRun } from '../../features/deliverySelection.js';
import type { ServiceConfiguration } from './appConfigurationGroups.js';
import type { IUnitScope } from './deliveryContext.js';
import { validateAppMigrations } from './applyAppMigrations.js';

/**
 * @file Specs of the unit check of the migrations an app ships (the strict reference rule, applied
 * to migration targets), on the delivery harness. A migration belongs to a unit: the core of the
 * bundle of the package that its `bundle` names (else the core of the manifest bundle), or its
 * `feature`. Every target belongs to a unit too: an entity by its bundle and name (or its
 * entityHid), a field by the key the entity holds it under, and the document an ensure or a
 * removeConfigurationListEntry writes, found the way its writer finds it (bundleHid before the
 * bundle name, by its name, the bundle for a create), also in a package whose plan did not read the
 * instance. A target in a unit the migration's unit may not build on is refused, in the words of
 * the strict reference check: the core never builds on a feature of its bundle, and any other unit
 * names what to add to its requires. The scope of the run says which units each unit may build on,
 * and whether the lines refuse the run (an install, an update) or are handed to `warn` (a
 * reconcile). What the other apps of the run deliver before it counts as a known target. A call
 * without a scope checks no unit. The real email and pdf migrations pass. So do the migrations of a
 * package that fills a field and renames it in a later version.
 */

/** A tracking entity of the safety package, with a field of tracking: what only tracking delivers. */
const PARCEL = 'Entity.6b10112a025de8e375b5cbcb';
/** The app of the safety package, the runner of its plans. */
const SAFETY_APP = fixtureHid('App', 'app');
/** The folder of the real app packages. */
const HERP_APPS = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '../../../../../herp-apps');

/** Version 1 of the safety package, with the entity parcel of tracking. */
function withParcel(configurations: ReadonlyArray<ServiceConfiguration> = featurePackage('v1').configurations): Array<ServiceConfiguration> {
    return [
        ...configurations,
        { _hid: PARCEL, type: 'entity', bundle: SAFETY, feature: TRACKING, name: 'parcel', label: 'Parcel', fields: { trackingCode: HIDS.trackingCode } },
    ];
}

/** An operation that sets a default for a field of an entity. */
function setDefault(entity: string, name: string, bundle: string = FIXTURE_BUNDLE): IMigrationOperation {
    return { action: 'setDefault', params: { entity, bundle, name, default: '-' } };
}

/** A migration of the safety package in its bundle: the core's, or a feature's. */
function safetyMigration(label: string, operations: Array<IMigrationOperation>, feature?: string): IAppMigration {
    return { bundle: FIXTURE_BUNDLE, version: '1.1.0', label: `${label} 1.1.0`, operations, ...feature === undefined ? {} : { feature } };
}

/** The lines of a refused migration check: the format joins them with ' | '. */
function migrationLinesOf(error: unknown): Array<string> {
    const message = error instanceof Error ? error.message : String(error);
    return message.replace(/^The shipped migrations cannot be applied: /, '').split(' | ');
}

/** The lines the check refuses with, none when it passes. `warn` takes what does not refuse. */
async function refusedLines(
    migrations: Array<IAppMigration>, delivered: ReadonlyArray<ServiceConfiguration>, scope: IUnitScope | undefined, warn?: (lines: Array<string>) => void,
): Promise<Array<string>> {
    try {
        await validateMigrationsInScope(migrations, [...delivered], scope, warn);
        return [];
    } catch (error) {
        return migrationLinesOf(error);
    }
}

/** The entry a requirement line asks to add, as the strict reference check writes it. */
function addToRequires(bundle: string, feature?: string): string {
    return feature === undefined ? `add {bundle: ${bundle}} to its requires` : `add {bundle: ${bundle}, feature: ${feature}} to its requires`;
}

/** The tail of a line where the core of a bundle builds on a feature of it. */
const CORE_ON_OWN_FEATURE = 'the core never builds on a feature of its bundle';

/** Every file below a folder by its path there, as an image reader hands them over. Undefined when there is no folder. */
function filesBelow(root: string): Array<IAppFile> | undefined {
    if (!Fs.existsSync(root)) {
        return undefined;
    }
    const files: Array<IAppFile> = [];
    const walk = (directory: string): void => {
        for (const entry of Fs.readdirSync(directory, { withFileTypes: true })) {
            const path = Path.join(directory, entry.name);
            if (entry.isDirectory()) {
                walk(path);
            } else {
                files.push({ name: Path.relative(root, path).split(Path.sep).join('/'), content: Fs.readFileSync(path, 'utf8') });
            }
        }
    };
    walk(root);
    return files;
}

/** A real app package as the core reads it from its image: the manifest, the configurations and the migrations. */
function realPackage(app: string): { hid: string; bundle: string; configurations: Array<ServiceConfiguration>; migrations: Array<IAppMigration> } {
    const root = Path.join(HERP_APPS, app);
    const manifest = parseManifest(Fs.readFileSync(Path.join(root, 'manifest.yml'), 'utf8'), `${app}/manifest.yml`);
    const data = installationDataFromManifest(manifest, (directory) => filesBelow(Path.join(root, directory)));
    const hid = typeof manifest.hid === 'string' ? manifest.hid : manifest.hid._hid;
    return { hid, bundle: manifest.bundle, configurations: data.configurations ?? [], migrations: data.migrations ?? [] };
}

describe('the units of the migrations an app ships', () => {
    const tree = useDeliveryTree('migration-units');

    /** The unit scope of a run of the safety package. */
    async function safetyScope(configurations: ReadonlyArray<ServiceConfiguration>, run: DeliveryRun = 'update'): Promise<IUnitScope | undefined> {
        const plan = await planInContext({ configurations: [...configurations] }, SAFETY, run, run === 'install' ? [] : undefined, otherApps({ runner: SAFETY_APP, apps: [] }));
        return plan.scope;
    }

    /** The lines a run of the safety package refuses its migrations with. */
    async function safetyLines(migrations: Array<IAppMigration>, configurations: ReadonlyArray<ServiceConfiguration> = withParcel()): Promise<Array<string>> {
        return refusedLines(migrations, configurations, await safetyScope(configurations));
    }

    describe('in the safety package', () => {
        beforeEach(async () => {
            await tree.seed(masterdataSeed());
        });

        it('refuses a core setDefault on an entity only tracking delivers', async () => {
            const migration = safetyMigration('core on parcel', [setDefault('parcel', 'trackingCode')]);

            expect(await safetyLines([migration])).toEqual([
                `core on parcel 1.1.0 (1.1.0): "setDefault" targets entity "parcel" of feature "tracking" — ${CORE_ON_OWN_FEATURE}`,
            ]);
        });

        it('refuses a billing migration on tracking\'s entity without requires, and lets it through with {SAFETY, TRACKING}', async () => {
            const migration = safetyMigration('billing on parcel', [setDefault('parcel', 'trackingCode')], BILLING);
            const requiresNothing = withRequires(withParcel(), BILLING, []);

            expect(await safetyLines([migration], requiresNothing)).toEqual([
                `billing on parcel 1.1.0 (1.1.0): "setDefault" targets entity "parcel" of feature "tracking" — which feature "billing" does not require — ${addToRequires(SAFETY, TRACKING)}`,
            ]);
            // The package as it is: billing requires {bundle: SAFETY, feature: TRACKING}.
            expect(await safetyLines([migration])).toEqual([]);
        });

        it('lets a tracking migration on a core entity through, with the field tracking docks into it', async () => {
            const migration = safetyMigration('tracking on order', [setDefault('order', 'trackingCode')], TRACKING);

            expect(await safetyLines([migration])).toEqual([]);
            // And every migration the package ships: the core's, tracking's and billing's.
            expect(await safetyLines(featurePackage('v1').migrations, featurePackage('v1').configurations)).toEqual([]);
        });

        it('refuses a core setDefault on order.trackingCode, a key only tracking\'s dock adds', async () => {
            const migration = safetyMigration('core on order', [setDefault('order', 'trackingCode')]);

            expect(await safetyLines([migration])).toEqual([
                `core on order 1.1.0 (1.1.0): "setDefault" targets field "trackingCode" of feature "tracking" — ${CORE_ON_OWN_FEATURE}`,
            ]);
        });

        it('finds an entity by its entityHid when the operation names none', async () => {
            const migration = safetyMigration('core renames on parcel', [{ action: 'renameField', params: { bundle: FIXTURE_BUNDLE, entityHid: PARCEL, from: 'code', to: 'parcelCode' } }]);

            expect(await safetyLines([migration])).toEqual([
                `core renames on parcel 1.1.0 (1.1.0): "renameField" targets entity "parcel" of feature "tracking" — ${CORE_ON_OWN_FEATURE}`,
            ]);
        });

        it('refuses a core ensureMenu of billing\'s menu, by its name or by its hid', async () => {
            const byName = safetyMigration('core menu', [{ action: 'ensureMenu', params: { bundle: FIXTURE_BUNDLE, name: 'billing', label: 'Billing' } }]);
            const byHid = safetyMigration('core menu by hid', [{ action: 'ensureMenu', params: { _hid: HIDS.billingMenu, bundle: FIXTURE_BUNDLE, name: 'invoices', label: 'Invoices' } }]);

            expect(await safetyLines([byName, byHid])).toEqual([
                `core menu 1.1.0 (1.1.0): "ensureMenu" targets menu "billing" of feature "billing" — ${CORE_ON_OWN_FEATURE}`,
                `core menu by hid 1.1.0 (1.1.0): "ensureMenu" targets menu "invoices" of feature "billing" — ${CORE_ON_OWN_FEATURE}`,
            ]);
        });

        it('refuses a core removeConfigurationListEntry on tracking\'s form, and lets tracking\'s own one through', async () => {
            const operation: IMigrationOperation = {
                action: 'removeConfigurationListEntry', params: { configType: 'form', bundle: FIXTURE_BUNDLE, name: 'trackingForm', list: 'layouts', entry: HIDS.trackingCode },
            };

            expect(await safetyLines([safetyMigration('core on the form', [operation])])).toEqual([
                `core on the form 1.1.0 (1.1.0): "removeConfigurationListEntry" targets form "trackingForm" of feature "tracking" — ${CORE_ON_OWN_FEATURE}`,
            ]);
            expect(await safetyLines([safetyMigration('tracking on the form', [operation], TRACKING)])).toEqual([]);
        });

        it('refuses a core migration on a masterdata entity without {MASTERDATA}, and lets it through with it', async () => {
            const migration = safetyMigration('core on product', [setDefault('product', 'title', 'masterdata')]);

            // One line per operation and unit: the entity and its field both lie in the core of masterdata.
            expect(await safetyLines([migration])).toEqual([
                `core on product 1.1.0 (1.1.0): "setDefault" targets entity "product" of the core of "masterdata" — which the core of "safety" does not require — ${addToRequires(MASTERDATA)}`,
            ]);
            expect(await safetyLines([migration], withRequires(withParcel(), SAFETY, [{ bundle: MASTERDATA, label: 'Masterdata' }]))).toEqual([]);
        });

        // The writer of an ensure or of removeConfigurationListEntry takes bundleHid before the
        // bundle name, and finds the document by its name in that bundle, never by its hid.
        it('finds the document an ensure or a list entry removal writes the way its writer does', async () => {
            const productForm = `form "productForm" of the core of "masterdata" — which the core of "safety" does not require — ${addToRequires(MASTERDATA)}`;
            const removal = safetyMigration('core removes by bundleHid', [{
                action: 'removeConfigurationListEntry', params: { configType: 'form', bundleHid: MASTERDATA, name: 'productForm', list: 'layouts', entry: HIDS.title },
            }]);
            const byBundleHid = safetyMigration('core form by bundleHid', [{ action: 'ensureForm', params: { bundleHid: MASTERDATA, name: 'productForm', label: 'Product' } }]);
            const ownHid = safetyMigration('core form with own hid', [{ action: 'ensureForm', params: { _hid: HIDS.ordersMenu, bundle: 'masterdata', name: 'productForm', label: 'Product' } }]);
            const create = safetyMigration('core creates a menu', [{ action: 'ensureMenu', params: { bundle: 'masterdata', name: 'stock', label: 'Stock' } }]);

            expect(await safetyLines([removal, byBundleHid, ownHid, create])).toEqual([
                `core removes by bundleHid 1.1.0 (1.1.0): "removeConfigurationListEntry" targets ${productForm}`,
                `core form by bundleHid 1.1.0 (1.1.0): "ensureForm" targets ${productForm}`,
                `core form with own hid 1.1.0 (1.1.0): "ensureForm" targets ${productForm}`,
                `core creates a menu 1.1.0 (1.1.0): "ensureMenu" targets menu "stock" of the core of "masterdata" — which the core of "safety" does not require — ${addToRequires(MASTERDATA)}`,
            ]);
        });

        it('names every refused target of every migration in one refusal, after the lines of the other checks', async () => {
            const typo = safetyMigration('core typo', [setDefault('order', 'noSuchField')]);
            const onParcel = safetyMigration('core on parcel', [setDefault('parcel', 'trackingCode')]);
            const onOrder = safetyMigration('core on order', [setDefault('order', 'trackingCode')]);

            expect(await safetyLines([typo, onParcel, onOrder])).toEqual([
                'core typo 1.1.0 (1.1.0): setDefault targets field "noSuchField", which neither exists nor is delivered',
                `core on parcel 1.1.0 (1.1.0): "setDefault" targets entity "parcel" of feature "tracking" — ${CORE_ON_OWN_FEATURE}`,
                `core on order 1.1.0 (1.1.0): "setDefault" targets field "trackingCode" of feature "tracking" — ${CORE_ON_OWN_FEATURE}`,
            ]);
        });

        it('names only the line of the feature for a migration whose feature the package does not deliver', async () => {
            const migration = safetyMigration('customs on order', [setDefault('order', 'trackingCode')], CUSTOMS);

            expect(await safetyLines([migration])).toEqual([`customs on order 1.1.0 (1.1.0): feature ${CUSTOMS} is no feature this package delivers`]);
        });

        it('checks no unit without the scope of a run, as the defensive call before the apply makes it', async () => {
            const migration = safetyMigration('core on order', [setDefault('order', 'trackingCode')]);

            await expect(validateAppMigrations([migration])).resolves.toBeUndefined();
            await expect(validateAppMigrations([migration], withParcel())).resolves.toBeUndefined();
        });

        describe('by run', () => {
            const migration = safetyMigration('core on order', [setDefault('order', 'trackingCode')]);
            const line = `core on order 1.1.0 (1.1.0): "setDefault" targets field "trackingCode" of feature "tracking" — ${CORE_ON_OWN_FEATURE}`;

            it('refuses an install and an update, and warns of nothing', async () => {
                for (const run of ['install', 'update'] as const) {
                    const warn = jest.fn<(lines: Array<string>) => void>();
                    expect(await refusedLines([migration], withParcel(), await safetyScope(withParcel(), run), warn)).toEqual([line]);
                    expect(warn).not.toHaveBeenCalled();
                }
            });

            // The strict reference lines only warn at a reapply and a reconcile.
            it('lets a reconcile of an install and of an update go on, and hands the line to warn once', async () => {
                for (const run of ['reconcileInstall', 'reconcileUpdate'] as const) {
                    const warn = jest.fn<(lines: Array<string>) => void>();
                    expect(await refusedLines([migration], withParcel(), await safetyScope(withParcel(), run), warn)).toEqual([]);
                    expect(warn.mock.calls).toEqual([[[line]]]);
                }
            });

            // The strict reference lines only warn at a reapply and a reconcile.
            it('still refuses the lines of the other checks at a reconcile, and warns of nothing then', async () => {
                const warn = jest.fn<(lines: Array<string>) => void>();
                const typo = safetyMigration('core typo', [setDefault('order', 'noSuchField')]);

                expect(await refusedLines([typo, migration], withParcel(), await safetyScope(withParcel(), 'reconcileUpdate'), warn)).toEqual([
                    'core typo 1.1.0 (1.1.0): setDefault targets field "noSuchField", which neither exists nor is delivered',
                ]);
                expect(warn).not.toHaveBeenCalled();
            });
        });
    });

    // Depot builds on the safety app, which is installed. Its update switches on features of the
    // safety app that a unit of depot needs: what they deliver comes before depot's migrations.
    describe('in the depot package, beside the safety app', () => {
        const SAFETY_ENTRY: IOtherAppEntry = {
            hid: SAFETY_APP, label: 'Safety net', bundle: SAFETY, installed: true, package: featurePackage('v1').configurations, version: '1.1.0', consent: 'matches',
        };

        /** Writes what an install of an app with these features left in the tree. */
        async function installed(app: IDeliveringApp, whole: ReadonlyArray<ServiceConfiguration>, on: ReadonlyArray<string>): Promise<void> {
            const selection = whole.filter((document) => {
                const feature = unitFeatureOf(document);
                return feature === undefined || on.includes(feature);
            });
            await tree.deliver(selection, app, undefined, whole);
        }

        /** The unit scope of an update of depot to a2, with ledger installed. */
        async function depotUpdateScope(): Promise<IUnitScope | undefined> {
            const plan = await planInContext({ configurations: dependentPackage('a2').configurations }, DEPOT, 'update', undefined, otherApps({ runner: DEPOT_APP_HID, apps: [SAFETY_ENTRY] }));
            expect(plan.problems).toEqual([]);
            expect((plan.coActivations ?? []).map((activation) => activation.app)).toEqual([SAFETY_APP]);
            return plan.scope;
        }

        /** A migration of ledger, in the bundle of depot. */
        function ledgerMigration(label: string, operations: Array<IMigrationOperation>): IAppMigration {
            return { bundle: 'depot', version: '1.1.0', label, operations, feature: LEDGER };
        }

        /** The safety app with these features, then depot 1.0.0 with ledger: what an update of depot finds. */
        async function installedBoth(safetyOn: ReadonlyArray<string>): Promise<void> {
            await installed(FEATURE_APP, featurePackage('v1').configurations, safetyOn);
            await installed(DEPOT_APP, dependentPackage('a1').configurations, [LEDGER]);
        }

        beforeEach(async () => {
            await tree.seed(masterdataSeed());
        });

        it('lets ledger\'s migration on billing\'s field through, which ledger requires and the update switches on first', async () => {
            await installedBoth([TRACKING]);
            const shipped = dependentPackage('a2');

            expect(await refusedLines(shipped.migrations, shipped.configurations, await depotUpdateScope())).toEqual([]);
        });

        it('counts what the safety app delivers before depot as a known target', async () => {
            // The safety app has neither tracking nor billing: the update switches on both, so
            // tracking's key trackingCode lands on the entity order before depot's migrations run.
            await installedBoth([]);
            const shipped = dependentPackage('a2');
            const onOrder = ledgerMigration('ledger on order', [setDefault('order', 'trackingCode')]);

            expect(await refusedLines([...shipped.migrations, onOrder], shipped.configurations, await depotUpdateScope())).toEqual([]);
        });

        it('refuses a migration of ledger on tracking\'s field while ledger requires nothing of the safety app', async () => {
            await installedBoth([TRACKING]);
            const shipped = dependentPackage('a1');
            const onOrder = ledgerMigration('ledger on order', [setDefault('order', 'trackingCode')]);
            const plan = await planInContext({ configurations: shipped.configurations }, DEPOT, 'update', undefined, otherApps({ runner: DEPOT_APP_HID, apps: [SAFETY_ENTRY] }));

            expect(await refusedLines([onOrder], shipped.configurations, plan.scope)).toEqual([
                `ledger on order (1.1.0): "setDefault" targets field "trackingCode" of feature "tracking" — which feature "ledger" does not require — ${addToRequires(SAFETY, TRACKING)}`,
            ]);
        });
    });

    // The plan of a package without features and requires that points only into its own bundle
    // reads nothing of the instance. Its migrations follow the rule all the same.
    describe('in a package without features that points only into its own bundle', () => {
        const SHIPPING_RUNNER = fixtureHid('App', 'shippingApp');
        const ownOnly: Array<ServiceConfiguration> = [
            { _hid: SHIPPING_BUNDLE, type: 'bundle', name: 'shipping', label: 'Shipping' },
            { _hid: SHIPPING_HIDS.carrier, type: 'entity', bundle: SHIPPING_BUNDLE, name: 'carrier', label: 'Carrier', fields: { name: SHIPPING_HIDS.name } },
            { _hid: SHIPPING_HIDS.name, type: 'field', bundle: SHIPPING_BUNDLE, name: 'name', fieldType: 'string', label: 'Name' },
        ];
        const onProduct: IAppMigration = { bundle: 'shipping', version: '1.1.0', label: 'on product', operations: [setDefault('product', 'title', 'masterdata')] };
        const line = `on product (1.1.0): "setDefault" targets entity "product" of the core of "masterdata" — which the core of "shipping" does not require — ${addToRequires(MASTERDATA)}`;

        beforeEach(async () => {
            await tree.seed(masterdataSeed());
        });

        /** The unit scope of a run of the shipping package. */
        async function shippingScope(run: DeliveryRun): Promise<IUnitScope | undefined> {
            const plan = await planInContext({ configurations: ownOnly }, SHIPPING_BUNDLE, run, undefined, otherApps({ runner: SHIPPING_RUNNER, apps: [] }));
            return plan.scope;
        }

        // The strict reference lines only warn at a reapply and a reconcile.
        it('refuses a migration on a masterdata entity at an install and an update, and warns of it at a reconcile', async () => {
            for (const run of ['install', 'update'] as const) {
                expect({ run, lines: await refusedLines([onProduct], ownOnly, await shippingScope(run)) }).toEqual({ run, lines: [line] });
            }
            const warn = jest.fn<(lines: Array<string>) => void>();
            expect(await refusedLines([onProduct], ownOnly, await shippingScope('reconcileUpdate'), warn)).toEqual([]);
            expect(warn.mock.calls).toEqual([[[line]]]);
        });
    });

    describe('the real app packages', () => {
        /** The unit scope of an update of a real app. */
        async function realScope(app: ReturnType<typeof realPackage>): Promise<IUnitScope | undefined> {
            const plan = await planInContext({ configurations: app.configurations }, app.bundle, 'update', undefined, otherApps({ runner: app.hid, apps: [] }));
            return plan.scope;
        }

        it('lets the migrations of email and pdf through', async () => {
            for (const name of ['email', 'pdf']) {
                const app = realPackage(name);
                expect(app.migrations.length).toBeGreaterThan(0);

                expect({ name, lines: await refusedLines(app.migrations, app.configurations, await realScope(app)) }).toEqual({ name, lines: [] });
            }
        });
    });

    // The vehicles of the fleet package had a field active. Version 1.1.0 fills it and 1.2.0
    // renames it to inUse, the name the package delivers it under.
    describe('in a package that fills a field and renames it in a later version', () => {
        const FLEET_APP = 'App.6b211e09ac0f14031552adf9';
        const FLEET = 'Bundle.6b211e09a871b52972c48035';
        const VEHICLE = 'Entity.6b211e0af58508a5038884e7';
        const IN_USE = 'Field__boolean.6b211e0ad3714c32b504d192';
        const configurations: Array<ServiceConfiguration> = [
            { _hid: FLEET, type: 'bundle', name: 'fleet', label: 'Fleet' },
            { _hid: VEHICLE, type: 'entity', bundle: FLEET, name: 'vehicle', label: 'Vehicle', fields: { inUse: IN_USE } },
            { _hid: IN_USE, type: 'field', fieldType: 'boolean', bundle: FLEET, name: 'inUse', label: 'In use', optional: false, defaultValue: true },
        ];
        const migrations: Array<IAppMigration> = [
            {
                bundle: 'fleet', version: '1.1.0', label: 'Backfill active on existing vehicles',
                operations: [{ action: 'setDefault', params: { entity: 'vehicle', bundle: 'fleet', name: 'active', default: true } }],
            },
            {
                bundle: 'fleet', version: '1.2.0', label: 'Rename the field active to inUse',
                operations: [{ action: 'renameField', params: { entity: 'vehicle', bundle: 'fleet', entityHid: VEHICLE, from: 'active', to: 'inUse' } }],
            },
        ];

        it('lets the migrations of the fleet package through on an instance that still holds the field active of vehicles', async () => {
            // An update from a version below 1.2.0 finds active, which the package delivers as
            // inUse under the same hid. A fresh instance lacks it, and its setDefault is refused
            // there by name, as the name check of a setDefault knows no later rename.
            await tree.seed({
                'fleet/fleet.bundle.yml': yaml.dump({ _hid: FLEET, type: 'bundle', name: 'fleet', label: 'Fleet' }),
                'fleet/entities/vehicle.entity.yml': yaml.dump({ _hid: VEHICLE, type: 'entity', bundle: FLEET, name: 'vehicle', label: 'Vehicle', fields: { active: IN_USE } }),
                'fleet/fields/vehicle/active.field.yml': yaml.dump({ _hid: IN_USE, type: 'field', fieldType: 'boolean', bundle: FLEET, name: 'active', label: 'Active' }),
            });
            const plan = await planInContext({ configurations }, FLEET, 'update', undefined, otherApps({ runner: FLEET_APP, apps: [] }));
            expect(migrations.map((migration) => migration.operations.map((operation) => operation.action))).toEqual([['setDefault'], ['renameField']]);

            expect(await refusedLines(migrations, configurations, plan.scope)).toEqual([]);
        });
    });
});
