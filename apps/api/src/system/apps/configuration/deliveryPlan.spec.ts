import { jest } from '@jest/globals';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import type { IAppReviewFeature, IRequirement } from 'herp-types';
import { fixtureHid } from '../../../../test/configTree/configTree.js';
import {
    breakAfter, otherApps, planInContext, useDeliveryTree, type IOtherAppEntry, type IPlanInContext,
} from '../../../../test/delivery/deliveryHarness.js';
import {
    DEPOT, DEPOT_APP_HID, DEPOT_HIDS, GATE, INVOICING, LEDGER, MASTERDATA_FEATURE, YARD, YARD_APP_HID, dependentPackage, masterdataFeatureSeed, yardPackage,
} from '../../../../test/delivery/dependentPackage.js';
import {
    BILLING, CUSTOMS, FEATURE_APP, HIDS, MASTERDATA, SAFETY, SHIPPING_APP, TRACKING, featurePackage, masterdataSeed, shippingPackage, withRequires, type FixtureVersion,
} from '../../../../test/delivery/featurePackage.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import type { IValues } from '../../fields/BaseCollection.js';
import type { IFieldWidgetType } from '../../fieldWidgets/FieldWidgetType.js';
import FieldWidgetTypeService from '../../fieldWidgets/FieldWidgetTypeService.js';
import MigrationService from '../../migrations/MigrationService.js';
import type { ServiceConfiguration } from './appConfigurationGroups.js';
import AppError from '../AppError.js';
import { validateCoActivations } from './coActivation.js';
import { isSystemHid, planDelivery, readDeliveryInstance, refuseProblemsOf } from './deliveryPlan.js';
import { liveKey, migrationsOfUnits, strictLinesRefuse, type DeliveryRun } from '../../features/deliverySelection.js';
import { isDockShaped } from '../../features/deliveryUnits.js';

/**
 * @file The single entry of a delivery run (deliveryPlan.ts) on the tree of the delivery harness.
 * It reads the instance once: the feature ymls from the disk (MigrationService.featureYmlsInTree,
 * the scan the writers use to find the folder of a feature) and the hid and bundle of every live
 * document from ConfigurationDAO.getAll. A feature counts as already there only through a whole
 * object of it with that hid in that bundle. A dock-shaped document of a type without lists can be
 * such an object, a dock only (a type with lists, or an entity) never. An adopted feature switches
 * on the features of its package it requires, and they run no migration of the update. A feature
 * yml that a broken run wrote counts as installed while the DAO is still stale, one marked deleted
 * gives markedDeleted with its path, and one that does not build counts as installed. It throws
 * nothing: the problems are returned. A run refuses a plan with problems through refuseProblemsOf.
 * A package without a feature yml that points only into itself and the system reads nothing of the
 * instance; one that docks into another bundle reads it once and is refused for the docks it does
 * not require, and one whose core declares requires reads it once to resolve them. A reference to
 * the record of its own app makes no read. The read answers the documents of the instance and the
 * test of a system object (isSystemHid): a system configuration, or a widget type the core
 * registers in a system bundle.
 *
 * The activations of other apps a run needs come dependency first, and an app comes once where one
 * of its plans holds the features of the others: at its first place when what that plan needs
 * comes before it, else at its later place when nothing between needs the app. An app whose plans
 * each switch on a feature the other does not comes in two parts, and so does an app whose later
 * plan needs an app that comes after its first place and needs it. The part of an app validates
 * with the parts before it. A need on a feature of an app further up the run that its run does not
 * switch on is refused with a line of its own.
 */

const TRACKING_YML = 'safety/features/tracking/tracking.feature.yml';

/** The app of the shipping package, the runner of its plans. */
const SHIPPING_RUNNER = fixtureHid('App', 'shippingApp');
/** The safety app, the runner of the plans of the feature package. */
const SAFETY_APP = fixtureHid('App', 'app');

/** The delivery context of a run of the safety app: no other app. */
function safetyContext(): ReturnType<typeof otherApps> {
    return otherApps({ runner: SAFETY_APP, apps: [] });
}
const BILLING_YML = 'safety/features/billing/billing.feature.yml';
const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
/** A widget type the core registers in the system bundle. */
const STRING_WIDGET_TYPE = 'FieldWidgetType.6278e30659d65733ff7a1588';

/** Every feature of a plan as `<state>` or `<state>, selected`, by its name. */
function unitsOf(features: ReadonlyArray<IAppReviewFeature>): Record<string, string> {
    return Object.fromEntries(features.map((feature) => [feature.name, feature.selected ? `${feature.state}, selected` : feature.state]));
}

/** A version of the package with the core and tracking only: what a first install delivers. */
function coreAndTracking(version: FixtureVersion): Array<ServiceConfiguration> {
    return featurePackage(version).configurations.filter((document) => (
        document.type === 'feature' ? document._hid === TRACKING : document.feature === undefined || document.feature === TRACKING
    ));
}

/** The first document of v1 with this hid. */
function documentOf(hid: string): ServiceConfiguration {
    const found = featurePackage('v1').configurations.find((candidate) => candidate._hid === hid);
    if (!found) {
        throw new Error(`v1 delivers no ${hid}`);
    }
    return found;
}

/** The yml of a feature of the package as a file of the tree, with more keys on top. */
function featureYml(hid: string, more: Record<string, unknown> = {}): string {
    return yaml.dump({ ...documentOf(hid), ...more });
}

/** Billing's menu as a whole object of the core, without the key: as a hand-built tree holds it. */
function billingMenuYml(): string {
    const { feature: _feature, ...menu } = documentOf(HIDS.billingMenu);
    return yaml.dump(menu);
}

describe('planDelivery, the single entry of a delivery run', () => {
    const tree = useDeliveryTree('delivery-plan');

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
    });

    async function planOf(run: 'install' | 'update' | 'reapply', chosen?: unknown) {
        const shipped = featurePackage('v1');
        return planDelivery({ configurations: shipped.configurations }, SAFETY, run, chosen, safetyContext());
    }

    it('lists every feature yml of the tree with its bundle, its deleted flag and its path below the tree', async () => {
        await tree.seed({
            [TRACKING_YML]: featureYml(TRACKING),
            [BILLING_YML]: featureYml(BILLING, { deleted: true }),
            // A yml of another bundle with the hid of tracking: the reader lists it under its bundle.
            'masterdata/features/tracking/tracking.feature.yml': featureYml(TRACKING, { bundle: MASTERDATA }),
        });

        const ymls = await MigrationService.getInstance().featureYmlsInTree();

        expect([...ymls].sort((a, b) => a.path.localeCompare(b.path))).toEqual([
            { hid: TRACKING, bundle: MASTERDATA, deleted: false, path: 'masterdata/features/tracking/tracking.feature.yml' },
            { hid: BILLING, bundle: SAFETY, deleted: true, path: BILLING_YML },
            { hid: TRACKING, bundle: SAFETY, deleted: false, path: TRACKING_YML },
        ]);
    });

    // A known limit: the writers find the folder of a feature in .yml files only. The
    // reader takes the same scan, so "installed" and "the writer finds its folder" agree.
    it('reads .yml files only, like the scan of the writers', async () => {
        await tree.seed({ 'safety/features/tracking/tracking.feature.yaml': featureYml(TRACKING) });

        expect(await MigrationService.getInstance().featureYmlsInTree()).toEqual([]);
    });

    it('lists nothing for a tree that cannot be read', async () => {
        Reflect.set(MigrationService.getInstance(), '_configurationsPath', Path.join(tree.root(), 'missing'));

        expect(await MigrationService.getInstance().featureYmlsInTree()).toEqual([]);
    });

    it('counts a feature yml that a broken run wrote as installed, while the DAO is stale', async () => {
        await expect(tree.apply(coreAndTracking('v1'), FEATURE_APP, breakAfter('ensureFeature', 'tracking'))).rejects.toThrow(/broken on purpose after ensureFeature tracking/);
        expect((await tree.files()).has(TRACKING_YML)).toBe(true);
        expect((await tree.instance()).some((document) => document._hid === TRACKING)).toBe(false);

        const plan = await planOf('install', []);

        expect(plan.problems).toEqual([]);
        expect(unitsOf(plan.features)).toEqual({ tracking: 'installed, selected', billing: 'off' });
        expect([...plan.runFeatures]).toEqual([TRACKING]);
    });

    it('gives markedDeleted for a yml marked deleted, never adopts it, and names its path when it is chosen', async () => {
        await tree.seed({
            [BILLING_YML]: featureYml(BILLING, { deleted: true }),
            // Billing's menu as a whole object: without the deleted yml, the update would adopt billing.
            'safety/menus/billing.menu.yml': billingMenuYml(),
        });

        const plan = await planOf('update');
        const chosen = await planOf('update', [BILLING]);

        expect(unitsOf(plan.features)).toEqual({ tracking: 'off', billing: 'markedDeleted' });
        expect(plan.problems).toEqual([]);
        expect(chosen.problems).toEqual([`feature "billing" lies marked deleted in ${BILLING_YML} — remove the file or the flag first`]);
    });

    it('counts a feature yml that does not build as installed', async () => {
        await tree.seed({ [TRACKING_YML]: featureYml(TRACKING, { requires: [{ bundle: 'not a bundle hid' }] }) });
        await tree.reload();
        expect(await tree.heldKey('feature', { _hid: TRACKING })).toBe('not held');

        const plan = await planOf('reapply');

        expect(unitsOf(plan.features)).toEqual({ tracking: 'installed, selected', billing: 'off' });
    });

    // Billing requires tracking: the adopted billing switches tracking on too, and tracking runs no
    // migration of the update.
    it('reads the live hids from the DAO: an object of billing on the instance adopts billing, with tracking it requires', async () => {
        await tree.seed({ 'safety/menus/billing.menu.yml': billingMenuYml() });

        const plan = await planOf('update');

        expect(unitsOf(plan.features)).toEqual({ tracking: 'off, selected', billing: 'alreadyThere, selected' });
        expect(plan.features.find((feature) => feature.hid === TRACKING)?.requiredBy).toEqual([BILLING]);
        expect(plan.configurations.some((document) => document._hid === BILLING)).toBe(true);
        // An adopted feature runs the migrations of the update.
        expect([...plan.runFeatures]).toEqual([BILLING]);
    });

    // An adoption counts a live object only when its hid and its bundle match the owner in the package.
    it('does not adopt billing through a hand copy of its menu in another bundle, as hid and bundle must match', async () => {
        const mine = 'Bundle.6b0ec621874b45fa1d8774fd';
        await tree.seed({
            'mine/mine.bundle.yml': yaml.dump({ _hid: mine, type: 'bundle', name: 'mine', label: 'Mine' }),
            'mine/menus/billing.menu.yml': yaml.dump({ _hid: HIDS.billingMenu, type: 'menu', bundle: mine, name: 'billing', label: 'My billing' }),
        });

        for (const run of ['install', 'update'] as const) {
            const plan = await planOf(run, [TRACKING]);
            expect({ run, units: unitsOf(plan.features), problems: plan.problems, runFeatures: [...plan.runFeatures] })
                .toEqual({ run, units: { tracking: 'off, selected', billing: 'off' }, problems: [], runFeatures: [] });
            expect(await tree.validate(plan.configurations, SAFETY, featurePackage('v1').configurations)).toEqual([]);
        }
    });

    // A dock-shaped document is no whole object, so it is no evidence for an adoption. Built as the
    // owner of its feature it fails, so the validation names it whatever is selected.
    it('does not adopt a feature through a dock-shaped document whose object is hand-built on the instance', async () => {
        const shipment = 'Entity.6b0ec62192b38d89d0c16c6e';
        await tree.seed({ 'safety/entities/shipment.entity.yml': yaml.dump({ _hid: shipment, type: 'entity', bundle: SAFETY, name: 'shipment', label: 'Shipment', fields: {} }) });
        const whole = [
            ...featurePackage('v1').configurations,
            { _hid: shipment, type: 'entity', bundle: SAFETY, feature: TRACKING, name: 'shipment', fields: { trackingCode: HIDS.trackingCode } },
        ];

        const plan = await planDelivery({ configurations: whole }, SAFETY, 'update', [], safetyContext());

        expect(unitsOf(plan.features)).toEqual({ tracking: 'off', billing: 'off' });
        expect(plan.problems).toEqual([]);
        expect(await tree.validate(plan.configurations, SAFETY, whole)).toEqual([
            'entity "shipment" of feature "tracking" (not selected): "value" is required for field [label] in schema Entity',
        ]);
    });

    // A dock-shaped document of a type without lists is a whole object where its schema needs
    // nothing more: a string field with its identity keys only. Its live hid adopts its feature, and
    // the adopted billing switches on tracking, which it requires.
    it('adopts billing through a dock-shaped whole document of a type without lists, with tracking it requires', async () => {
        const code = 'Field.6b0ed9caef7d73304a52b2da';
        const owned = { _hid: code, type: 'field', bundle: SAFETY, feature: BILLING, name: 'billingCode', fieldType: 'string' };
        expect(isDockShaped(owned)).toBe(true);
        await tree.seed({ 'safety/fields/billingCode.field.yml': yaml.dump({ ...owned, feature: undefined, label: 'Billing code' }, { skipInvalid: true }) });

        const plan = await planDelivery({ configurations: [...featurePackage('v1').configurations, owned] }, SAFETY, 'update', undefined, safetyContext());

        expect(unitsOf(plan.features)).toEqual({ tracking: 'off, selected', billing: 'alreadyThere, selected' });
        expect(plan.features.find((feature) => feature.hid === TRACKING)?.requiredBy).toEqual([BILLING]);
        expect([...plan.runFeatures]).toEqual([BILLING]);
    });

    it('does not count a yml of tracking that lies in another bundle', async () => {
        await tree.seed({ 'masterdata/features/tracking/tracking.feature.yml': featureYml(TRACKING, { bundle: MASTERDATA }) });

        const plan = await planOf('update');

        expect(unitsOf(plan.features)).toEqual({ tracking: 'off', billing: 'off' });
    });

    it('throws nothing: a choice that is no list is returned as a problem', async () => {
        const plan = await planOf('install', 'tracking');

        expect(plan.problems).toEqual(['features is not a list of feature hids: "tracking"']);
    });

    it('reads the feature ymls, the documents and their live keys, knows the system objects, and lists no app of a bundle', async () => {
        await tree.seed({ [TRACKING_YML]: featureYml(TRACKING) });

        const read = await readDeliveryInstance();

        expect(read.featureYmls).toEqual([{ hid: TRACKING, bundle: SAFETY, deleted: false, path: TRACKING_YML }]);
        expect(read.documents).toEqual(await tree.instance());
        expect(read.documents.map((document) => document._hid)).toEqual(expect.arrayContaining([MASTERDATA, HIDS.product]));
        expect([read.live.has(liveKey(MASTERDATA, undefined)), read.live.has(liveKey(HIDS.product, MASTERDATA))]).toEqual([true, true]);
        expect([read.isSystem(SYSTEM_BUNDLE), read.isSystem(HIDS.product)]).toEqual([true, false]);
        expect(read.appsOfBundle(MASTERDATA)).toEqual([]);
    });

    // The core knows its system objects without reading the tree: a system configuration, and a
    // widget type it registers in the system bundle. A widget type an app delivers is no system
    // object, also while it is registered.
    it('takes a system configuration and a widget type of the system bundle for system objects, and nothing else', async () => {
        const appWidgetType: IFieldWidgetType = {
            _hid: 'FieldWidgetType.6b0ff6f18387bb96065396ee', type: 'fieldWidgetType', bundle: MASTERDATA, name: 'priceTag', label: 'Price tag',
            widgetType: 'display', forFieldsOf: 'Field__string', source: { app: 'App.6b0ff6f11277f1fa35419d0a', entry: 'widgets/widgets.js', export: 'priceTag' },
        };

        const registered = await FieldWidgetTypeService.getInstance().withPendingTypes([appWidgetType], async () => [
            FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(String(appWidgetType._hid)) !== undefined,
            isSystemHid(String(appWidgetType._hid)),
        ]);

        expect(registered).toEqual([true, false]);
        expect([SYSTEM_BUNDLE, STRING_WIDGET_TYPE, MASTERDATA, HIDS.product, 'FieldWidgetType.6b0ff710e1a0c3b9eacbab10'].map(isSystemHid))
            .toEqual([true, true, false, false, false]);
    });

    it('runs the migrations of the core and of the installed features only', async () => {
        await tree.seed({ [TRACKING_YML]: featureYml(TRACKING) });

        const plan = await planOf('update');

        expect(migrationsOfUnits(featurePackage('v1').migrations, plan.runFeatures).map((migration) => migration.label)).toEqual(['core 1.1.0', 'tracking 1.1.0']);
    });
});

describe('planDelivery of a package without a feature yml', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    // A package without features that points only into itself and the system has nothing the
    // instance decides, so its plan reads nothing of the instance.
    it('reads nothing of the instance for a package that points only into itself, and delivers the whole package', async () => {
        const scan = jest.spyOn(MigrationService.getInstance(), 'featureYmlsInTree');
        const live = jest.spyOn(ConfigurationDAO.getInstance(), 'getAll');
        const configurations = shippingPackage().filter((document) => document.bundle !== MASTERDATA);

        const plan = await planInContext({ configurations }, SHIPPING_APP.bundle, 'install', undefined, otherApps({ runner: SHIPPING_RUNNER, apps: [] }));

        expect(scan).not.toHaveBeenCalled();
        expect(live).not.toHaveBeenCalled();
        expect(plan.problems).toEqual([]);
        expect(plan.features).toEqual([]);
        expect(plan.configurations).toEqual(configurations);
    });

    // A widget type of the app names the app's own record: that is the app's own too.
    it('reads nothing of the instance for a package whose widget type names its own app', async () => {
        const scan = jest.spyOn(MigrationService.getInstance(), 'featureYmlsInTree');
        const live = jest.spyOn(ConfigurationDAO.getInstance(), 'getAll');
        const widgetType = {
            _hid: 'FieldWidgetType.6b104b4196402b3901d6feb5', type: 'fieldWidgetType', bundle: SHIPPING_APP.bundle, name: 'labelPreview', label: 'Label preview',
            widgetType: 'display', forFieldsOf: 'Field__string', source: { app: SHIPPING_RUNNER, entry: 'widgets/widgets.js', export: 'labelPreview' },
        };
        const configurations = [...shippingPackage().filter((document) => document.bundle !== MASTERDATA), widgetType];

        const plan = await planInContext({ configurations }, SHIPPING_APP.bundle, 'install', undefined, otherApps({ runner: SHIPPING_RUNNER, apps: [] }));

        expect([scan.mock.calls.length, live.mock.calls.length]).toEqual([0, 0]);
        expect(plan.problems).toEqual([]);
    });

    // The validation of the migrations checks in the unit scope, so the scope says whether the lines
    // of the strict check refuse the run, by the one rule of strictLinesRefuse.
    // The strict reference lines only warn at a reapply and a reconcile.
    it('tells the unit scope whether the lines of the strict reference check refuse the run', async () => {
        const configurations = shippingPackage().filter((document) => document.bundle !== MASTERDATA);
        const runs: Array<DeliveryRun> = ['install', 'reconcileInstall', 'update', 'reconcileUpdate', 'reapply', 'activate'];

        const refuses: Record<string, boolean> = {};
        for (const run of runs) {
            const plan = await planDelivery({ configurations }, SHIPPING_APP.bundle, run, run === 'activate' ? [] : undefined, otherApps({ runner: SHIPPING_RUNNER, apps: [] }));
            refuses[run] = plan.scope.strictRefuses;
        }

        expect(refuses).toEqual(Object.fromEntries(runs.map((run) => [run, strictLinesRefuse(run)])));
        expect(refuses).toEqual({ install: true, reconcileInstall: false, update: true, reconcileUpdate: false, reapply: false, activate: true });
    });

    // A core that declares requires has entries the instance decides: its plan reads the instance
    // through the delivery context, and resolves them.
    it('reads the instance for a package without features whose core declares requires, and resolves its entries', async () => {
        const scan = jest.spyOn(MigrationService.getInstance(), 'featureYmlsInTree').mockResolvedValue([]);
        const seeded = Object.values(masterdataSeed()).map((content) => yaml.load(content) as IValues);
        const live = jest.spyOn(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async (type?: string) => (
            type === undefined ? seeded : seeded.filter((document) => document.type === type)
        ));
        const ownOnly = shippingPackage().filter((document) => document.bundle !== MASTERDATA);
        const configurations = withRequires(ownOnly, SHIPPING_APP.bundle, [{ bundle: MASTERDATA, label: 'Masterdata' }]);

        const plan = await planDelivery({ configurations }, SHIPPING_APP.bundle, 'install', undefined, otherApps({ runner: SHIPPING_RUNNER, apps: [] }));

        expect([scan.mock.calls.length, live.mock.calls.length]).toEqual([1, 1]);
        expect(plan.problems).toEqual([]);
        expect(plan.requirements).toEqual([{ bundle: SHIPPING_APP.bundle, requires: [{ bundle: MASTERDATA, label: 'Masterdata', state: 'installed' }] }]);
        expect(plan.configurations).toEqual(configurations);
    });

    // A dock into another bundle needs the instance to name the unit it docks into: the plan reads
    // it once, and the docks into masterdata, which shipping does not require, are refused.
    it('reads the instance once for a package that docks into another bundle, and refuses the docks it does not require', async () => {
        const scan = jest.spyOn(MigrationService.getInstance(), 'featureYmlsInTree').mockResolvedValue([]);
        const seeded = Object.values(masterdataSeed()).map((content) => yaml.load(content) as IValues);
        const live = jest.spyOn(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async (type?: string) => (
            type === undefined ? seeded : seeded.filter((document) => document.type === type)
        ));
        const addition = (doc: string, hid: string): string => `${doc} of the core of "shipping" docks into the core of "masterdata" (${hid}), `
            + `which the core of "shipping" does not require — add {bundle: ${MASTERDATA}} to its requires`;

        const plan = await planInContext({ configurations: shippingPackage() }, SHIPPING_APP.bundle, 'install', undefined, otherApps({ runner: SHIPPING_RUNNER, apps: [] }));

        expect(live).toHaveBeenCalledTimes(1);
        expect(scan.mock.calls.length).toBeLessThanOrEqual(1);
        expect(plan.problems).toEqual([addition('entity "product"', HIDS.product), addition('form "productForm"', HIDS.productForm)]);
    });
});

// Three apps in a chain: the depot app (A) needs a feature of the safety app (X) and gate of the
// yard app (Y), and gate needs billing of X. The plan of Y switches on billing in X too.
describe('the activations of other apps in the order of a run', () => {
    const tree = useDeliveryTree('delivery-plan-order');

    /** The app whose manifest names the masterdata bundle and whose package ships its feature catalog. */
    const CATALOG_APP = fixtureHid('App', 'catalogApp');
    const NEEDS_TRACKING: IRequirement = { bundle: SAFETY, feature: TRACKING, label: 'Tracking' };
    const NEEDS_CATALOG: IRequirement = { bundle: MASTERDATA, feature: MASTERDATA_FEATURE, label: 'Catalog' };
    const NEEDS_GATE: IRequirement = { bundle: YARD, feature: GATE, label: 'Gate' };
    const NEEDS_LEDGER: IRequirement = { bundle: DEPOT, feature: LEDGER, label: 'Ledger' };

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
    });

    /** X installed with nothing switched on, from a version of its package, and Y installed with gate off. */
    async function installXAndY(safety: ReadonlyArray<ServiceConfiguration>): Promise<void> {
        await tree.deliver(safety.filter((document) => document.type !== 'feature' && document.feature === undefined), FEATURE_APP, undefined, safety);
        const yard = yardPackage();
        await tree.deliver(yard.filter((document) => document.type === 'bundle'), { name: 'yard-app', bundle: YARD }, undefined, yard);
    }

    /** X and Y as other apps of the run, X with this package at this version. */
    function xAndY(safety: ReadonlyArray<ServiceConfiguration>, version: string): Array<IOtherAppEntry> {
        return [
            { hid: SAFETY_APP, label: 'Safety net', bundle: SAFETY, installed: true, package: safety, version, consent: 'matches' },
            { hid: YARD_APP_HID, label: 'Yard', bundle: YARD, installed: true, package: yardPackage(), version: '1.0.0', consent: 'matches' },
        ];
    }

    /** The plan of an install of A with invoicing, which needs these. Its form, which places billing's field, is left out. */
    function planDepot(needs: ReadonlyArray<IRequirement>, apps: ReadonlyArray<IOtherAppEntry>): Promise<IPlanInContext> {
        const depot = withRequires(dependentPackage('a1').configurations.filter((document) => document._hid !== DEPOT_HIDS.invoicingForm), INVOICING, needs);
        return planInContext({ configurations: depot }, DEPOT, 'install', [INVOICING], otherApps({ runner: DEPOT_APP_HID, apps }));
    }

    /** The activations of a plan in their order: the app, the features each switches on, and the units that need it. */
    function activationsOf(plan: IPlanInContext): Array<{ app: string; features: Array<string>; neededBy: Array<string> }> {
        return (plan.coActivations ?? []).map((activation) => ({
            app: activation.app,
            features: activation.plan.features.filter((feature) => feature.selected && feature.state !== 'installed').map((feature) => feature.hid),
            neededBy: activation.neededBy,
        }));
    }

    it('plans an app once that the run and an app it switches on both need, at its first place, for both units', async () => {
        const safety = featurePackage('v1').configurations;
        await installXAndY(safety);

        const plan = await planDepot([NEEDS_TRACKING, NEEDS_GATE, NEEDS_LEDGER], xAndY(safety, '1.1.0'));

        expect(plan.problems).toEqual([]);
        expect(activationsOf(plan)).toEqual([
            { app: SAFETY_APP, features: [TRACKING, BILLING], neededBy: [INVOICING, GATE] },
            { app: YARD_APP_HID, features: [GATE], neededBy: [INVOICING] },
        ]);
        // What the other apps deliver before the run holds the part of X once.
        expect((plan.scope?.coDelivered ?? []).filter((document) => document._hid === TRACKING)).toHaveLength(1);
    });

    // Billing needs catalog of a fourth app, which the plan of Y puts after the first place of X.
    it('plans an app once at its later place when what it needs there comes after its first place', async () => {
        const safety = withRequires(featurePackage('v1').configurations, BILLING, [NEEDS_TRACKING, NEEDS_CATALOG]);
        await installXAndY(safety);
        const catalog: IOtherAppEntry = {
            hid: CATALOG_APP, label: 'Catalog app', bundle: MASTERDATA, installed: true, version: '2.0.0', consent: 'matches',
            package: Object.values(masterdataFeatureSeed()).map((content) => yaml.load(content) as ServiceConfiguration),
        };

        const plan = await planDepot([NEEDS_TRACKING, NEEDS_GATE, NEEDS_LEDGER], [...xAndY(safety, '1.1.0'), catalog]);

        expect(plan.problems).toEqual([]);
        expect(activationsOf(plan)).toEqual([
            { app: CATALOG_APP, features: [MASTERDATA_FEATURE], neededBy: [BILLING] },
            { app: SAFETY_APP, features: [TRACKING, BILLING], neededBy: [INVOICING, GATE] },
            { app: YARD_APP_HID, features: [GATE], neededBy: [INVOICING] },
        ]);
    });

    // Gate needs customs of X, which X's run, further up, does not switch on: that is no unit the
    // run only brings, it is off. The line says so.
    it('refuses a need on a feature of an app further up the run that its run does not switch on', async () => {
        const safety = withRequires(featurePackage('v2').configurations, BILLING, [NEEDS_TRACKING, NEEDS_GATE]);
        await installXAndY(safety);
        const yard = withRequires(yardPackage(), GATE, [{ bundle: SAFETY, feature: CUSTOMS, label: 'Customs' }]);
        const apps = xAndY(safety, '1.2.0').map((entry) => (entry.hid === YARD_APP_HID ? { ...entry, package: yard } : entry));

        const plan = await planDepot([{ bundle: SAFETY, feature: BILLING, label: 'Billing' }, NEEDS_LEDGER], apps);

        expect(plan.problems).toEqual([
            'app "Safety net": feature "billing" needs feature "Gate" of app "Yard", which needs feature "customs", which is off and which this run does not switch on — '
            + 'switch it on first, then run this again',
        ]);
        expect(plan.coActivations).toEqual([]);
    });

    // Gate's menu hangs below billing's menu, which only X's part brings in the run: the part of Y
    // validates with the part of X before it.
    it('validates the part of an app with the parts before it', async () => {
        const safety = featurePackage('v1').configurations;
        await installXAndY(safety);
        const apps = xAndY(safety, '1.1.0').map((entry) => (entry.hid === YARD_APP_HID ? { ...entry, package: yardPackage({ gateMenu: true }) } : entry));

        const plan = await planDepot([NEEDS_TRACKING, NEEDS_GATE, NEEDS_LEDGER], apps);

        expect(plan.problems).toEqual([]);
        expect(activationsOf(plan).map((activation) => activation.app)).toEqual([SAFETY_APP, YARD_APP_HID]);
        await expect(validateCoActivations({ coActivations: plan.coActivations ?? [] })).resolves.toBeUndefined();
    });

    // Invoicing needs gate and customs. Gate needs billing, and customs needs billing and catalog:
    // the plan of X for customs needs catalog, which comes after Y, and Y needs X. So X comes in two
    // parts, the second after catalog.
    it('plans an app in two parts when its later plan needs an app placed after its first place, which needs it', async () => {
        const safety = withRequires(featurePackage('v2').configurations, CUSTOMS, [{ bundle: SAFETY, feature: BILLING, label: 'Billing' }, NEEDS_CATALOG]);
        await installXAndY(safety);
        const catalog: IOtherAppEntry = {
            hid: CATALOG_APP, label: 'Catalog app', bundle: MASTERDATA, installed: true, version: '2.0.0', consent: 'matches',
            package: Object.values(masterdataFeatureSeed()).map((content) => yaml.load(content) as ServiceConfiguration),
        };

        const plan = await planDepot([NEEDS_GATE, { bundle: SAFETY, feature: CUSTOMS, label: 'Customs' }, NEEDS_LEDGER], [...xAndY(safety, '1.2.0'), catalog]);

        expect(plan.problems).toEqual([]);
        expect(activationsOf(plan).map((activation) => ({ app: activation.app, features: activation.features }))).toEqual([
            { app: SAFETY_APP, features: [TRACKING, BILLING] },
            { app: YARD_APP_HID, features: [GATE] },
            { app: CATALOG_APP, features: [MASTERDATA_FEATURE] },
            { app: SAFETY_APP, features: [TRACKING, BILLING, CUSTOMS] },
        ]);
    });

    // Customs and billing need nothing of each other: no plan of X holds the features of the other.
    it('plans an app in two parts when each of its plans switches on a feature the other does not', async () => {
        const safety = featurePackage('v2').configurations;
        await installXAndY(safety);

        const plan = await planDepot([{ bundle: SAFETY, feature: CUSTOMS, label: 'Customs' }, NEEDS_GATE, NEEDS_LEDGER], xAndY(safety, '1.2.0'));

        expect(plan.problems).toEqual([]);
        expect(activationsOf(plan)).toEqual([
            { app: SAFETY_APP, features: [CUSTOMS], neededBy: [INVOICING] },
            { app: SAFETY_APP, features: [TRACKING, BILLING], neededBy: [GATE] },
            { app: YARD_APP_HID, features: [GATE], neededBy: [INVOICING] },
        ]);
    });
});

describe('refuseProblemsOf, the refusal of a run before its first write', () => {
    it('refuses a plan with problems, one problem per line', () => {
        expect(() => refuseProblemsOf({ problems: ['first line', 'second line'] }))
            .toThrow(new AppError('badData', 'The app cannot be delivered as asked:\n- first line\n- second line'));
    });

    it('lets a plan without problems through', () => {
        expect(() => refuseProblemsOf({ problems: [] })).not.toThrow();
    });
});
