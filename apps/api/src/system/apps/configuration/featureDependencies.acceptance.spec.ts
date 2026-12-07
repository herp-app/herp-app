import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import { jest } from '@jest/globals';
import type { IAppMigration, IAppReviewFeature, IConfigChange, IRequirement } from 'herp-types';
import { fixtureHid, maskGeneratedHids, renderChanges } from '../../../../test/configTree/configTree.js';
import {
    CUSTOMS_DESK, DEPOT, DEPOT_APP, DEPOT_APP_HID, DEPOT_HIDS, INVOICING, LEDGER, MASTERDATA_FEATURE, SHARER_APP_HID, WAREHOUSE, dependentPackage, masterdataFeatureSeed,
} from '../../../../test/delivery/dependentPackage.js';
import {
    otherApps, planInContext, useDeliveryTree, validateMigrationsInScope, type IDeliveringApp, type IFakeDeliveryContext, type IOtherAppEntry, type IPlanInContext,
} from '../../../../test/delivery/deliveryHarness.js';
import {
    BILLING, CUSTOMS, FEATURE_APP, HIDS, MASTERDATA, SAFETY, SHIPPING_APP, SHIPPING_BUNDLE, SIDEBAR_LAYOUT, TRACKING, featurePackage, masterdataSeed, shippingPackage,
    stripFeatures, withRequires, withoutOwnDocks, type FixtureVersion,
} from '../../../../test/delivery/featurePackage.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import MigrationService from '../../migrations/MigrationService.js';
import type { DeliveryRun } from '../../features/deliverySelection.js';
import type { ServiceConfiguration } from './appConfigurationGroups.js';

/**
 * @file The acceptance specs of the dependencies of features at function level: what `requires`
 * means for a delivery, on the delivery harness. The plan of an activation in another app also
 * counts the reads of the tree: one for the whole plan, the plan of the other app included.
 * The packages are the versioned feature package of the safety app (test/delivery/featurePackage.ts)
 * and the dependent package of the depot app (test/delivery/dependentPackage.ts). A run goes the
 * way the run call sites take it: the plan with the fake delivery context of the run
 * (planInContext, otherApps), then the validation of the selected documents and of the migrations
 * in the unit scope of the plan, the review, and the apply with the reload. Every refused run is
 * checked for the exact lines, for nothing that ran, and for a byte-equal tree. The AppService
 * level is in install/featureDependencies.apps.acceptance.spec.ts.
 *
 * A feature of another installed app that a unit needs is planned in that app: its activation
 * plan comes first, and what that app needs comes before it, with one read of the instance and of
 * every package. A need that cannot be met that way refuses with a line naming the app: a package
 * that changed since its consent, a version without the feature, two apps with the feature, a
 * package that cannot be read, or a busy app. So does a circle across apps, a unit only this run
 * brings, or a problem of the activation plan of that app (with the app in front). A feature on by
 * default that has such a need stays off instead, and the other needs on that app are still met.
 * Only a busy app refuses the run whatever root reaches it, also one app down: busy is transient,
 * try again. One app down, only the busy line is transient, and a lasting problem of that plan
 * still leaves the feature on by default off. The packages of the candidates are read at once.
 * Every value in a line is escaped, the version of an app too.
 *
 * Every line follows the line texts of the dependency model: a unit is `the core of "<bundle>"` or
 * `feature "<feature>"`, a requirement is named by its label, else its name, else its hid, a bundle
 * by its name, every name JSON-quoted and every hid bare.
 *
 * The strict reference check lets a unit point at or dock into only its own unit, what it
 * requires (also through other requirements) and the system. The core never builds on a feature of
 * its own bundle. The check refuses an install, an update and an activation. Its line for a
 * migration target refuses an install and an update: an activation runs no migration. A reapply
 * and a reconcile of a package that was consented before go on, and the plan keeps the line as a
 * warning. Every other line refuses every run.
 */

const SAFETY_APP = fixtureHid('App', 'app');
/** The app of the shipping package, the runner of its plans. */
const SHIPPING_RUNNER = fixtureHid('App', 'shippingApp');
const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
const BUNDLE_FOLDER = 'safety';
const TRACKING_YML = `${BUNDLE_FOLDER}/features/tracking/tracking.feature.yml`;
const GOLDEN = Path.join(Path.dirname(new URL(import.meta.url).pathname), 'goldens', 'delivery.noFeature.golden.txt');

/** The requirements of a1, as the package states them. */
const CORE_NEEDS: ReadonlyArray<IRequirement> = [{ bundle: SAFETY, label: 'Safety net' }];
const INVOICING_NEEDS: ReadonlyArray<IRequirement> = [{ bundle: SAFETY, feature: BILLING, label: 'Billing' }, { bundle: DEPOT, feature: LEDGER, label: 'Ledger' }];

/**
 * The lines of the model, as these tests meet them. A line named `<what>Into<unit>` is one of the
 * strict reference check: a document points at or docks into a unit its own unit does not require.
 */
const LINES = {
    depotMissingWarehouse: `the core of "depot" needs "Warehouse" (${WAREHOUSE}), which this instance does not have — install "Warehouse" first`,
    trackingMissingMasterdata: `feature "tracking" needs "Masterdata" (${MASTERDATA}), which this instance does not have — install "Masterdata" first`,
    featureUnderWrongBundle: 'feature "invoicing" requires feature "Ledger" under bundle "safety", but it belongs to "depot" — name the bundle the feature belongs to',
    noAppDeliversCatalog: 'feature "invoicing" needs feature "Catalog" of "masterdata", which is not installed, and no installed app delivers bundle "masterdata" — there is no package to switch it on from',
    reapplySwitchesNothingOn: 'feature "invoicing" needs feature "Ledger", which is not installed — a reapply switches nothing on: activate "Ledger" first',
    requiredFeatureMarkedDeleted: `feature "billing" needs feature "Tracking", which lies marked deleted in ${TRACKING_YML} — remove the file or the flag first`,
    cycle: 'feature "invoicing" needs itself: feature "invoicing" → feature "ledger" → feature "invoicing" — units may not need each other in a circle',
    coreRequiresOwnFeature: 'the core of "depot" requires feature "Ledger" of its own bundle — the core never builds on a feature of its bundle; move what the core needs into the core',
    corePointsAtOwnFeature: `menu "depot" of the core of "depot" points at feature "invoicing" (${DEPOT_HIDS.invoicingMenu}) — the core never builds on a feature of its bundle`,
    customsDeskIntoInvoicing: `menu "customsDesk" of feature "customsDesk" points at feature "invoicing" (${DEPOT_HIDS.invoicingMenu}), which feature "customsDesk" does not require — `
        + `add {bundle: ${DEPOT}, feature: ${INVOICING}} to its requires`,
    shipmentFormIntoMasterdata: `form "shipmentForm" of the core of "depot" points at the core of "masterdata" (${HIDS.title}), which the core of "depot" does not require — `
        + `add {bundle: ${MASTERDATA}} to its requires`,
    safetyProductIntoMasterdata: `entity "product" of the core of "safety" docks into the core of "masterdata" (${HIDS.product}), which the core of "safety" does not require — `
        + `add {bundle: ${MASTERDATA}} to its requires`,
    shippingProductIntoMasterdata: `entity "product" of the core of "shipping" docks into the core of "masterdata" (${HIDS.product}), which the core of "shipping" does not require — `
        + `add {bundle: ${MASTERDATA}} to its requires`,
    shippingFormIntoMasterdata: `form "productForm" of the core of "shipping" docks into the core of "masterdata" (${HIDS.productForm}), which the core of "shipping" does not require — `
        + `add {bundle: ${MASTERDATA}} to its requires`,
    trackingIntoMasterdata: `entity "product" of feature "tracking" docks into the core of "masterdata" (${HIDS.product}), which feature "tracking" does not require — `
        + `add {bundle: ${MASTERDATA}} to its requires`,
    coreMigrationIntoFeature: 'core into ledger 1.0.0 (1.0.0): "setDefault" targets field "ledgerNo" of feature "ledger" — the core never builds on a feature of its bundle',
    packageChanged: 'feature "invoicing" needs feature "Billing" of app "Safety net", whose package no longer matches what was installed — update "Safety net" first (version 1.2.0 is waiting)',
    customsNotDelivered: 'feature "customsDesk" needs feature "Customs" of app "Safety net", which version 1.1.0 of "Safety net" does not deliver — update "Safety net" first',
    customsNotDeliveredForInvoicing: 'feature "invoicing" needs feature "Customs" of app "Safety net", which version 1.1.0 of "Safety net" does not deliver — update "Safety net" first',
    twoAppsDeliverBilling: 'feature "invoicing" needs feature "Billing" of "safety", which both "Safety net" and "Sharer" deliver — one feature has one app',
    packageUnreadable: 'feature "invoicing" needs feature "Billing" of app "Safety net", whose package cannot be read: the docker daemon does not answer',
    cycleAcrossApps: 'feature "invoicing" needs itself: feature "invoicing" → feature "billing" → feature "invoicing" — units may not need each other in a circle',
    ledgerIntoBilling: `entity "shipment" of feature "ledger" points at feature "billing" (${HIDS.invoiceNo}), which feature "ledger" does not require — `
        + `add {bundle: ${SAFETY}, feature: ${BILLING}} to its requires`,
    ledgerOnlyThisRunBrings: 'feature "invoicing" needs feature "Billing" of app "Safety net", which needs feature "ledger" that this run only brings — '
        + 'install without feature "invoicing" first, then switch it on',
    coreOnlyThisRunBrings: 'feature "invoicing" needs feature "Billing" of app "Safety net", which needs the core of "depot" that this run only brings — '
        + 'install without feature "invoicing" first, then switch it on',
    busy: '"Safety net" is busy: another run of it is in flight — try again when it is done',
    billingMissingWarehouse: `feature "billing" needs "Warehouse" (${WAREHOUSE}), which this instance does not have — install "Warehouse" first`,
} as const;

/** Ledger of depot, as a requirement names it. */
const NEEDS_LEDGER_OF_DEPOT: IRequirement = { bundle: DEPOT, feature: LEDGER, label: 'Ledger' };

/** Every feature of a plan as `<state>` or `<state>, selected`, by its name. */
function unitsOf(features: ReadonlyArray<IAppReviewFeature> | undefined): Record<string, string> {
    return Object.fromEntries((features ?? []).map((feature) => [feature.name, feature.selected ? `${feature.state}, selected` : feature.state]));
}

/** The feature of a plan by its hid. */
function featureOf(plan: IPlanInContext, hid: string): IAppReviewFeature | undefined {
    return plan.features.find((feature) => feature.hid === hid);
}

/** The feature a document delivers: a feature yml its own hid, any other document its key. Undefined for the core. */
function unitOfDocument(document: ServiceConfiguration): string | undefined {
    if (document.type === 'feature') {
        return String(document._hid);
    }
    return typeof document.feature === 'string' && document.feature !== '' ? document.feature : undefined;
}

/** A version of the safety package with only the core and the named features: what a run of them delivers. */
function handSelected(version: FixtureVersion, on: ReadonlyArray<string>): Array<ServiceConfiguration> {
    return featurePackage(version).configurations.filter((document) => {
        const unit = unitOfDocument(document);
        return unit === undefined || on.includes(unit);
    });
}

/** Every string a plan holds, at any depth: a line the plan keeps is found whatever list holds it. */
function stringsIn(value: unknown, into: Array<string> = [], seen: Set<unknown> = new Set()): Array<string> {
    if (typeof value === 'string') {
        into.push(value);
    } else if (value instanceof Set) {
        [...value].forEach((entry) => stringsIn(entry, into, seen));
    } else if (value && typeof value === 'object' && !seen.has(value)) {
        seen.add(value);
        Object.values(value).forEach((entry) => stringsIn(entry, into, seen));
    }
    return into;
}

/** The lines of a refused migration check: the existing format joins them with ' | '. */
function migrationLinesOf(error: unknown): Array<string> {
    const message = error instanceof Error ? error.message : String(error);
    return message.replace(/^The shipped migrations cannot be applied: /, '').split(' | ');
}

/** What a run of the harness gets. */
interface IRunInput {
    configurations: ReadonlyArray<ServiceConfiguration>;
    migrations?: Array<IAppMigration>;
    ownBundle: string;
    app: IDeliveringApp;
    run: DeliveryRun;
    chosen?: unknown;
    context: IFakeDeliveryContext;
}

/** The result of one delivery run. */
interface IRunResult {
    /** The lines that refused the run before the first write: the plan's, the validation's or the migration check's. */
    refused: Array<string>;
    plan: IPlanInContext;
    changes: Array<IConfigChange>;
    ran: Array<string>;
    /** The tree before the run. */
    before: Map<string, string>;
}

describe('the dependencies of features (acceptance, function level)', () => {
    const tree = useDeliveryTree('feature-dependencies');

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
    });

    /** The delivery context of a run of depot: the other apps as given. */
    function depotContext(apps: ReadonlyArray<IOtherAppEntry> = []): IFakeDeliveryContext {
        return otherApps({ runner: DEPOT_APP_HID, apps });
    }

    /** The delivery context of a run of the safety app or the shipping app: no other app. */
    function soloContext(runner: string = SAFETY_APP): IFakeDeliveryContext {
        return otherApps({ runner, apps: [] });
    }

    /** The safety app as another app of the run: installed at v1, its package under a consent that matches. */
    const SAFETY_ENTRY: IOtherAppEntry = {
        hid: SAFETY_APP, label: 'Safety net', bundle: SAFETY, installed: true, package: featurePackage('v1').configurations, version: '1.1.0', consent: 'matches',
    };

    /**
     * A run as the call sites take it: the plan with the context, then the validation of the selected
     * documents (with the whole package) and of the migrations in the unit scope of the plan, the
     * review, and the apply with the reload.
     */
    async function runDelivery(input: IRunInput): Promise<IRunResult> {
        const before = await tree.files();
        const whole = [...input.configurations];
        const plan = await planInContext({ configurations: whole }, input.ownBundle, input.run, input.chosen, input.context);
        const refusedWith = (refused: Array<string>): IRunResult => ({ refused, plan, changes: [], ran: [], before });
        if (plan.problems.length > 0) {
            return refusedWith(plan.problems);
        }
        const invalid = await tree.validate(plan.configurations, input.ownBundle, whole);
        if (invalid.length > 0) {
            return refusedWith(invalid);
        }
        try {
            await validateMigrationsInScope(input.migrations ?? [], whole, plan.scope);
        } catch (error) {
            return refusedWith(migrationLinesOf(error));
        }
        const changes = await tree.review(plan.configurations, input.ownBundle, whole);
        const ran = await tree.deliver(plan.configurations, input.app, undefined, whole);
        return { refused: [], plan, changes, ran, before };
    }

    /** A run of the depot app with a version of its package. */
    function runDepot(run: DeliveryRun, chosen: unknown, shipped = dependentPackage('a1'), context = depotContext()): Promise<IRunResult> {
        return runDelivery({ configurations: shipped.configurations, migrations: shipped.migrations, ownBundle: DEPOT, app: DEPOT_APP, run, chosen, context });
    }

    /** A run of the safety app with a list of documents. */
    function runSafety(run: DeliveryRun, chosen: unknown, configurations: ReadonlyArray<ServiceConfiguration> = featurePackage('v1').configurations): Promise<IRunResult> {
        return runDelivery({ configurations, ownBundle: SAFETY, app: FEATURE_APP, run, chosen, context: soloContext() });
    }

    /** A refused run: exactly these lines, nothing ran, the tree byte-equal. */
    async function expectRefused(result: IRunResult, lines: ReadonlyArray<string>): Promise<void> {
        expect(result.refused).toEqual(lines);
        expect(result.ran).toEqual([]);
        expect(await tree.files()).toEqual(result.before);
    }

    /** The tree an earlier install of the safety app with these features left, written by the apply. */
    async function installSafety(on: ReadonlyArray<string>): Promise<void> {
        await tree.deliver(handSelected('v1', on), FEATURE_APP, undefined, featurePackage('v1').configurations);
    }

    /** Empty the tree and reload: a fresh host without the masterdata seed. */
    async function emptyTree(): Promise<void> {
        for (const entry of await Fs.promises.readdir(tree.root())) {
            await Fs.promises.rm(Path.join(tree.root(), entry), { recursive: true, force: true });
        }
        await tree.reload();
    }

    describe('own requirements inside the depot package', () => {
        beforeEach(async () => {
            await installSafety([TRACKING, BILLING]);
        });

        it('the choice of invoicing switches on ledger, which invoicing requires, with requiredBy', async () => {
            const { refused, plan } = await runDepot('install', [INVOICING]);

            expect(refused).toEqual([]);
            expect(unitsOf(plan.features)).toEqual({ invoicing: 'off, selected', ledger: 'off, selected', customsDesk: 'off' });
            expect(featureOf(plan, LEDGER)?.requiredBy).toEqual([INVOICING]);
            expect(featureOf(plan, INVOICING)?.requiredBy).toBeUndefined();
            expect(featureOf(plan, INVOICING)?.requires).toEqual([
                { ...INVOICING_NEEDS[0], state: 'installed' },
                { ...INVOICING_NEEDS[1], state: 'activatesAlso' },
            ]);
        });

        // invoicing comes first in the package and requires ledger: ledger's yml is still written first.
        it('the yml of ledger is written before the yml of invoicing, the dependency first', async () => {
            const { refused, ran } = await runDepot('install', [INVOICING]);

            expect(refused).toEqual([]);
            const ledger = ran.indexOf('ensureFeature ledger');
            const invoicing = ran.indexOf('ensureFeature invoicing');
            expect(ledger).toBeGreaterThanOrEqual(0);
            expect(ledger).toBeLessThan(invoicing);
        });

        it('refuses a cycle of requires inside the package, whatever is chosen', async () => {
            for (const chosen of [[], [INVOICING]]) {
                await expectRefused(await runDepot('install', chosen, dependentPackage('a1', 'withCycle')), [LINES.cycle]);
            }
        });

        it('refuses the core pointing at a feature of its own bundle, whatever is chosen', async () => {
            for (const chosen of [[], [INVOICING]]) {
                await expectRefused(await runDepot('install', chosen, dependentPackage('a1', 'withCoreIntoOwnFeature')), [LINES.corePointsAtOwnFeature]);
            }
        });

        // A feature may point at the core of its bundle without requires. The control is a changed
        // copy of the input: customsDesk pointing at invoicing, which it does not require, is refused.
        it('lets a feature point at the core of its own bundle, and refuses it pointing at a feature it does not require', async () => {
            const plain = await planInContext({ configurations: dependentPackage('a1').configurations }, DEPOT, 'install', [INVOICING], depotContext());
            expect(plain.problems).toEqual([]);

            const control = dependentPackage('a1').configurations.map((document) => (
                document._hid === DEPOT_HIDS.customsDeskMenu ? { ...document, parent: DEPOT_HIDS.invoicingMenu } : document
            ));
            const refused = await planInContext({ configurations: control }, DEPOT, 'install', [INVOICING], depotContext());
            expect(refused.problems).toEqual([LINES.customsDeskIntoInvoicing]);
        });

        it('refuses the core pointing into masterdata without requiring it, and lets it through with {MASTERDATA}', async () => {
            await expectRefused(await runDepot('install', [], dependentPackage('a1', 'withForeignReach')), [LINES.shipmentFormIntoMasterdata]);

            const shipped = dependentPackage('a1', 'withForeignReach');
            const declared = { ...shipped, configurations: withRequires(shipped.configurations, DEPOT, [...CORE_NEEDS, { bundle: MASTERDATA, label: 'Masterdata' }]) };
            expect((await runDepot('install', [], declared)).refused).toEqual([]);
        });

        // The strict reference check allows what a unit requires, transitively: invoicing requires
        // billing, billing requires tracking, and tracking requires the core of masterdata, whose
        // title invoicing may place. A check that reads only the direct requires of invoicing
        // refuses this case.
        it('lets invoicing place the title of masterdata, which it requires through billing and tracking', async () => {
            const shipped = dependentPackage('a1');
            const slotOf = (slotId: string, field: string): Record<string, unknown> => ({ slotId, element: { field: { fieldReference: field } } });
            const configurations = shipped.configurations.map((document) => (document._hid === DEPOT_HIDS.invoicingForm
                ? { ...document, layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slotOf('left', HIDS.invoiceNo), slotOf('right', DEPOT_HIDS.ledgerNo), slotOf('bottom', HIDS.title)] }] }
                : document));

            const { refused, plan } = await runDepot('install', [INVOICING, LEDGER], { ...shipped, configurations });

            expect(refused).toEqual([]);
            expect(plan.problems).toEqual([]);
            expect(JSON.stringify(configurations.find((document) => document._hid === DEPOT_HIDS.invoicingForm))).toContain(HIDS.title);
        });

        // System objects need no requires: the layout of every form is a system layout. The unit
        // scope of the plan says so.
        it('lets every unit point at a system object, which the unit scope names system', async () => {
            const plan = await planInContext({ configurations: dependentPackage('a1').configurations }, DEPOT, 'install', [INVOICING], depotContext());

            expect(plan.problems).toEqual([]);
            expect(plan.scope?.unitOf(SIDEBAR_LAYOUT)).toBe('system');
            expect(plan.scope?.unitOf(HIDS.title)).toEqual({ bundle: MASTERDATA });
            expect(plan.scope?.unitOf(HIDS.invoiceNo)).toEqual({ bundle: SAFETY, feature: BILLING });
            expect(plan.scope?.unitOf(DEPOT_HIDS.ledgerNo)).toEqual({ bundle: DEPOT, feature: LEDGER });
            expect(plan.scope?.unitOf(fixtureHid('Menu', 'menu'))).toBeUndefined();
        });

        it('refuses a core migration on a field of a feature, and lets it through as a migration of that feature', async () => {
            const shipped = dependentPackage('a1', 'withCoreMigrationIntoFeature');
            await expectRefused(await runDepot('install', [], shipped), [LINES.coreMigrationIntoFeature]);

            const ofLedger = { ...shipped, migrations: shipped.migrations.map((migration) => (migration.label === 'core into ledger 1.0.0' ? { ...migration, feature: LEDGER } : migration)) };
            expect((await runDepot('install', [], ofLedger)).refused).toEqual([]);
        });

        it('refuses a requirement on a bundle this instance does not have, naming its label', async () => {
            await expectRefused(await runDepot('install', [], dependentPackage('a1', 'withMissingBundle')), [LINES.depotMissingWarehouse]);
        });

        // No app of the bundle of masterdata is listed, so no package can switch the feature on.
        it('refuses a feature of a bundle no installed app delivers, and passes once its yml lies in the tree', async () => {
            await expectRefused(await runDepot('install', [INVOICING], dependentPackage('a1', 'withAppLessFeature')), [LINES.noAppDeliversCatalog]);

            await tree.seed(masterdataFeatureSeed());
            const { refused, plan } = await runDepot('install', [INVOICING], dependentPackage('a1', 'withAppLessFeature'));
            expect(refused).toEqual([]);
            expect(featureOf(plan, INVOICING)?.requires?.[2]).toEqual({ bundle: MASTERDATA, feature: MASTERDATA_FEATURE, label: 'Catalog', state: 'installed' });
        });

        it('refuses a reapply whose installed feature needs an own feature that is not installed', async () => {
            const invoicingYml = dependentPackage('a1').configurations.find((document) => document._hid === INVOICING);
            await tree.seed({ 'depot/features/invoicing/invoicing.feature.yml': yaml.dump(invoicingYml) });

            await expectRefused(await runDepot('reapply', undefined), [LINES.reapplySwitchesNothingOn]);
        });

        it('counts a requirement on the system bundle as installed', async () => {
            const shipped = dependentPackage('a1');
            const configurations = withRequires(shipped.configurations, INVOICING, [...INVOICING_NEEDS, { bundle: SYSTEM_BUNDLE, label: 'System' }]);

            const plan = await planInContext({ configurations }, DEPOT, 'install', [INVOICING], depotContext());

            expect(plan.problems).toEqual([]);
            expect(featureOf(plan, INVOICING)?.requires?.[2]).toEqual({ bundle: SYSTEM_BUNDLE, label: 'System', state: 'installed' });
        });

        it('refuses a requirement that names an own feature under another bundle, whatever is chosen', async () => {
            const shipped = dependentPackage('a1');
            const configurations = withRequires(shipped.configurations, INVOICING, [INVOICING_NEEDS[0], { bundle: SAFETY, feature: LEDGER, label: 'Ledger' }]);

            await expectRefused(await runDepot('install', [], { ...shipped, configurations }), [LINES.featureUnderWrongBundle]);
        });

        // Only the lines of the strict reference check are soft at a reapply and a reconcile. A
        // cycle and a feature named under the wrong bundle refuse every run.
        it('refuses a cycle and a feature under the wrong bundle at a reapply and a reconcile too', async () => {
            const shipped = dependentPackage('a1');
            const wrongBundle = { ...shipped, configurations: withRequires(shipped.configurations, INVOICING, [INVOICING_NEEDS[0], { bundle: SAFETY, feature: LEDGER, label: 'Ledger' }]) };
            const cases = [{ shipped: dependentPackage('a1', 'withCycle'), line: LINES.cycle }, { shipped: wrongBundle, line: LINES.featureUnderWrongBundle }];

            for (const run of ['reapply', 'reconcileInstall', 'reconcileUpdate'] as const) {
                for (const { shipped: refusedPackage, line } of cases) {
                    const result = await runDepot(run, undefined, refusedPackage);
                    expect({ run, refused: result.refused }).toEqual({ run, refused: [line] });
                    await expectRefused(result, [line]);
                }
            }
        });

        it('refuses the core requiring a feature of its own bundle with only that refusal: no cycle line, nothing switched on', async () => {
            const shipped = dependentPackage('a1');
            const configurations = withRequires(shipped.configurations, DEPOT, [...CORE_NEEDS, { bundle: DEPOT, feature: LEDGER, label: 'Ledger' }]);

            const result = await runDepot('install', [], { ...shipped, configurations });

            await expectRefused(result, [LINES.coreRequiresOwnFeature]);
            expect(featureOf(result.plan, LEDGER)?.selected).toBe(false);
        });

        // Every run builds the owners of an off feature through their schema, so a broken feature
        // shows before it is switched on. The yml of customsDesk is broken, and its only hid that
        // this instance does not know (customs, which v1 of safety lacks) sits in its requires.
        // The line is the one the validation gives once customs is known.
        it('builds an off feature yml whose only unknown hid sits in its requires, and names its error', async () => {
            const shipped = dependentPackage('a1');
            const configurations = shipped.configurations.map((document) => (document._hid === CUSTOMS_DESK ? { ...document, enabledByDefault: 'sometimes' } : document));

            await expectRefused(await runDepot('install', [], { ...shipped, configurations }), [
                'feature "customsDesk" of feature "customsDesk" (not selected): "value" must be a boolean for field [enabledByDefault] in schema Feature -- Wrong value: sometimes',
            ]);
        });
    });

    it('plans the activation of billing in the safety app, which pulls in tracking, dependency first, with one instance read', async () => {
        await installSafety([]);
        const context = depotContext([SAFETY_ENTRY]);
        // The DAO reader is the spy of the harness already: its calls are counted from here on.
        const scan = jest.spyOn(MigrationService.getInstance(), 'featureYmlsInTree');
        const live = jest.spyOn(ConfigurationDAO.getInstance(), 'getAll');
        const [scanBefore, liveBefore] = [scan.mock.calls.length, live.mock.calls.length];

        const plan = await planInContext({ configurations: dependentPackage('a1').configurations }, DEPOT, 'install', [INVOICING], context);
        const read = [scan.mock.calls.length - scanBefore, live.mock.calls.length - liveBefore];
        scan.mockRestore();

        // One read of the tree for the plan of depot and the plan of the safety app inside it.
        expect(read).toEqual([1, 1]);
        expect(plan.problems).toEqual([]);
        expect(featureOf(plan, INVOICING)?.requires?.[0]).toEqual({ ...INVOICING_NEEDS[0], state: 'coActivated', app: SAFETY_APP });
        expect((plan.coActivations ?? []).map((activation) => ({ app: activation.app, label: activation.label, version: activation.version, bundle: activation.bundle, neededBy: activation.neededBy })))
            .toEqual([{ app: SAFETY_APP, label: 'Safety net', version: '1.1.0', bundle: SAFETY, neededBy: [INVOICING] }]);
        const activation = plan.coActivations?.[0]?.plan;
        expect(unitsOf(activation?.features)).toEqual({ tracking: 'off, selected', billing: 'off, selected' });
        expect(activation?.features.find((feature) => feature.hid === TRACKING)?.requiredBy).toEqual([BILLING]);
        // Tracking needs the core of masterdata: the bundle lies in the tree, though no app delivers it.
        expect(activation?.features.find((feature) => feature.hid === TRACKING)?.requires).toEqual([{ bundle: MASTERDATA, label: 'Masterdata', state: 'installed' }]);
        // The documents of the activation: tracking's before billing's.
        const units = (activation?.configurations ?? []).map(unitOfDocument);
        expect(units.indexOf(TRACKING)).toBeLessThan(units.indexOf(BILLING));
        expect(context.asked()).toEqual([SAFETY_APP]);
        expect(context.reads()).toBe(1);
    });

    // A feature of another installed app that a unit needs is switched on in that app: its
    // activation plan comes first, and what that app needs comes before it. Every line that refuses
    // such a need names the app. Safety has tracking installed and billing off.
    describe('the activation of other apps the run needs', () => {
        /** The app whose manifest names the masterdata bundle and whose package ships its feature catalog. */
        const CATALOG_APP = fixtureHid('App', 'catalogApp');
        const NEEDS_CATALOG: IRequirement = { bundle: MASTERDATA, feature: MASTERDATA_FEATURE, label: 'Catalog' };
        const CATALOG_ENTRY: IOtherAppEntry = {
            hid: CATALOG_APP, label: 'Catalog app', bundle: MASTERDATA, installed: true, version: '2.0.0', consent: 'matches',
            package: Object.values(masterdataFeatureSeed()).map((content) => yaml.load(content) as ServiceConfiguration),
        };

        beforeEach(async () => {
            await installSafety([TRACKING]);
        });

        /** The safety app whose billing also needs these, next to tracking. */
        function safetyWhoseBillingNeeds(...more: Array<IRequirement>): IOtherAppEntry {
            return { ...SAFETY_ENTRY, package: withRequires(featurePackage('v1').configurations, BILLING, [{ bundle: SAFETY, feature: TRACKING, label: 'Tracking' }, ...more]) };
        }

        /** The plan of an install of depot with a choice, beside these other apps. */
        async function planDepot(apps: ReadonlyArray<IOtherAppEntry>, chosen: Array<string> = [INVOICING], configurations = dependentPackage('a1').configurations): Promise<{
            plan: IPlanInContext;
            context: IFakeDeliveryContext;
        }> {
            const context = depotContext(apps);
            return { plan: await planInContext({ configurations }, DEPOT, 'install', chosen, context), context };
        }

        /** The activations of a plan by app, with the units that need each. */
        function activationsOf(plan: IPlanInContext): Array<{ app: string; neededBy: Array<string> }> {
            return (plan.coActivations ?? []).map((activation) => ({ app: activation.app, neededBy: activation.neededBy }));
        }

        it('plans the app that a switched-on app needs before that app, with one read of the instance and of every package', async () => {
            const { plan, context } = await planDepot([safetyWhoseBillingNeeds(NEEDS_CATALOG), CATALOG_ENTRY]);

            expect(plan.problems).toEqual([]);
            expect(activationsOf(plan)).toEqual([{ app: CATALOG_APP, neededBy: [BILLING] }, { app: SAFETY_APP, neededBy: [INVOICING] }]);
            const [catalog, safety] = plan.coActivations ?? [];
            expect(unitsOf(catalog?.plan.features)).toEqual({ catalog: 'off, selected' });
            expect(featureOf(safety.plan, BILLING)?.requires?.[1]).toEqual({ ...NEEDS_CATALOG, state: 'coActivated', app: CATALOG_APP });
            // What the other apps deliver before the run, dependency first.
            const coDelivered = (plan.scope?.coDelivered ?? []).map((document) => String(document._hid));
            expect(coDelivered.indexOf(MASTERDATA_FEATURE)).toBeGreaterThanOrEqual(0);
            expect(coDelivered.indexOf(MASTERDATA_FEATURE)).toBeLessThan(coDelivered.indexOf(BILLING));
            expect(context.reads()).toBe(1);
            expect(context.asked()).toEqual([SAFETY_APP, CATALOG_APP]);
        });

        it('plans an app that two units need once, for both', async () => {
            const shipped = withRequires(dependentPackage('a1').configurations, INVOICING, [...INVOICING_NEEDS, NEEDS_CATALOG]);

            const { plan, context } = await planDepot([safetyWhoseBillingNeeds(NEEDS_CATALOG), CATALOG_ENTRY], [INVOICING], shipped);

            expect(plan.problems).toEqual([]);
            expect(activationsOf(plan)).toEqual([{ app: CATALOG_APP, neededBy: [BILLING, INVOICING] }, { app: SAFETY_APP, neededBy: [INVOICING] }]);
            expect(context.asked()).toEqual([SAFETY_APP, CATALOG_APP]);
        });

        it('refuses a need on an app whose package no longer matches its consent, with the version that waits', async () => {
            const { plan } = await planDepot([{ ...SAFETY_ENTRY, consent: 'changed', pending: '1.2.0' }]);

            expect(plan.problems).toEqual([LINES.packageChanged]);
            expect(featureOf(plan, INVOICING)?.requires?.[0]).toEqual({ ...INVOICING_NEEDS[0], state: 'refused', problem: LINES.packageChanged });
            expect(plan.coActivations).toEqual([]);
        });

        it('refuses a need the installed version of the app does not deliver', async () => {
            const { plan } = await planDepot([SAFETY_ENTRY], [CUSTOMS_DESK]);

            expect(plan.problems).toEqual([LINES.customsNotDelivered]);
            expect(plan.coActivations).toEqual([]);
        });

        it('escapes the version of the app in the line of a version without the feature', async () => {
            const { plan } = await planDepot([{ ...SAFETY_ENTRY, version: '1.1.0\n- forged' }], [CUSTOMS_DESK]);

            expect(plan.problems).toEqual([LINES.customsNotDelivered.replace('version 1.1.0 of', 'version 1.1.0\\n- forged of')]);
        });

        it('refuses a need that two installed apps deliver', async () => {
            const sharer: IOtherAppEntry = { hid: SHARER_APP_HID, label: 'Sharer', bundle: SAFETY, installed: true, package: featurePackage('v1').configurations, consent: 'matches' };

            const { plan } = await planDepot([SAFETY_ENTRY, sharer]);

            expect(plan.problems).toEqual([LINES.twoAppsDeliverBilling]);
            expect(plan.coActivations).toEqual([]);
        });

        // A run holds the lock of every app it lists while it reads: the packages are read at once.
        it('reads the packages of every installed app of the bundle at once, and judges them in their order', async () => {
            const sharer = (hid: string, label: string): IOtherAppEntry => ({ hid, label, bundle: SAFETY, installed: true, package: [], consent: 'matches' });
            const context = depotContext([SAFETY_ENTRY, sharer(SHARER_APP_HID, 'Sharer'), sharer('App.6b104d8bfe881830287f924e', 'Third')]);
            const events: Array<string> = [];
            const slow: IFakeDeliveryContext = {
                ...context,
                consentedPackage: async (app) => {
                    events.push(`read ${app.label}`);
                    await new Promise((resolve) => { setTimeout(resolve, 20); });
                    events.push(`done ${app.label}`);
                    return context.consentedPackage(app);
                },
            };

            const plan = await planInContext({ configurations: dependentPackage('a1').configurations }, DEPOT, 'install', [INVOICING], slow);

            expect(plan.problems).toEqual([]);
            expect(events.slice(0, 3)).toEqual(['read Safety net', 'read Sharer', 'read Third']);
        });

        it('refuses a need on an app whose package cannot be read, naming the app and the reason', async () => {
            const { plan } = await planDepot([{ ...SAFETY_ENTRY, consent: 'unreadable', reason: 'the docker daemon does not answer' }]);

            expect(plan.problems).toEqual([LINES.packageUnreadable]);
        });

        // A run cannot lock a busy app, so it cannot read its package either.
        it('refuses a need on an app that is busy, without reading its package', async () => {
            const { plan, context } = await planDepot([{ ...SAFETY_ENTRY, busy: true }]);

            expect(plan.problems).toEqual([LINES.busy]);
            expect(context.asked()).toEqual([]);
        });

        // Busy is transient: the run may pass once the other run is done. So it refuses the run
        // whatever root reaches it. Invoicing, on by default here, does not stay off for it.
        it('refuses an install without a choice whose feature on by default needs an app that is busy, and does not leave the feature off', async () => {
            const shipped = dependentPackage('a1').configurations.map((document) => (document._hid === INVOICING ? { ...document, enabledByDefault: true } : document));
            const context = depotContext([{ ...SAFETY_ENTRY, busy: true }]);

            const plan = await planInContext({ configurations: shipped }, DEPOT, 'install', undefined, context);

            expect(plan.problems).toEqual([LINES.busy]);
            expect([...plan.withheld]).toEqual([]);
            expect(featureOf(plan, INVOICING)?.requires?.[0]).toEqual({ ...INVOICING_NEEDS[0], state: 'refused', problem: LINES.busy });
            expect(plan.coActivations).toEqual([]);
            expect(context.asked()).toEqual([]);
        });

        // Billing of safety needs the catalog app, which is busy. The activation plan of safety is
        // refused by it, and that refusal stays transient one app up: invoicing, on by default
        // here, does not stay off, and the run names the line of safety's plan.
        it('refuses an install without a choice when the activation plan of the other app meets an app that is busy', async () => {
            const shipped = dependentPackage('a1').configurations.map((document) => (document._hid === INVOICING ? { ...document, enabledByDefault: true } : document));
            const context = depotContext([safetyWhoseBillingNeeds(NEEDS_CATALOG), { ...CATALOG_ENTRY, busy: true }]);

            const plan = await planInContext({ configurations: shipped }, DEPOT, 'install', undefined, context);

            expect(plan.problems).toEqual([`app "Safety net": ${LINES.busy.replace('"Safety net"', '"Catalog app"')}`]);
            expect([...plan.withheld]).toEqual([]);
            expect(plan.coActivations).toEqual([]);
        });

        // Billing of safety needs the warehouse bundle, which this instance does not have, and the
        // catalog app, which is busy, in either order. The need on safety shows the busy line, and
        // only that line is transient. The warehouse line lasts, so it still leaves invoicing, on by
        // default here, off. The run is refused for the busy app and names every line of that plan.
        it('names only the busy line as transient when the activation plan of the other app also has a lasting problem', async () => {
            const busy = `app "Safety net": ${LINES.busy.replace('"Safety net"', '"Catalog app"')}`;
            const lasting = `app "Safety net": ${LINES.billingMissingWarehouse}`;
            const needsWarehouse: IRequirement = { bundle: WAREHOUSE, label: 'Warehouse' };
            const shipped = dependentPackage('a1').configurations.map((document) => (document._hid === INVOICING ? { ...document, enabledByDefault: true } : document));

            for (const needs of [[needsWarehouse, NEEDS_CATALOG], [NEEDS_CATALOG, needsWarehouse]]) {
                const context = (): IFakeDeliveryContext => depotContext([safetyWhoseBillingNeeds(...needs), { ...CATALOG_ENTRY, busy: true }]);

                const byDefault = await planInContext({ configurations: shipped }, DEPOT, 'install', undefined, context());
                expect([byDefault.problems, byDefault.transient, [...byDefault.withheld]]).toEqual([[busy, lasting], [busy], [INVOICING]]);
                expect(featureOf(byDefault, INVOICING)?.requires?.[0]).toEqual({ ...INVOICING_NEEDS[0], state: 'refused', problem: busy });
                expect(byDefault.coActivations).toEqual([]);

                const chosen = await planInContext({ configurations: shipped }, DEPOT, 'install', [INVOICING], context());
                expect([chosen.problems, chosen.transient, [...chosen.withheld]]).toEqual([[busy, lasting], [busy], []]);
            }
        });

        it('refuses units that need each other in a circle across two apps, once', async () => {
            const { plan } = await planDepot([safetyWhoseBillingNeeds({ bundle: DEPOT, feature: INVOICING, label: 'Invoicing' })]);

            expect(plan.problems).toEqual([LINES.cycleAcrossApps]);
        });

        // One owner group per bundle cannot apply the core of depot or ledger, then billing, then
        // invoicing: the run refuses, and the line says how to get there in two runs.
        it('refuses a switched-on feature of another app that needs a unit only this run brings', async () => {
            const ledger = await planDepot([safetyWhoseBillingNeeds(NEEDS_LEDGER_OF_DEPOT)]);
            expect(ledger.plan.problems).toEqual([LINES.ledgerOnlyThisRunBrings]);
            expect(ledger.plan.coActivations).toEqual([]);

            const core = await planDepot([safetyWhoseBillingNeeds({ bundle: DEPOT, label: 'Depot' })]);
            expect(core.plan.problems).toEqual([LINES.coreOnlyThisRunBrings]);
        });

        // The core of depot, or its ledger, lies installed: no run only brings them, so billing
        // may need them in an activation of invoicing.
        it('lets a switched-on feature of another app need an installed unit of the run, its core or a feature', async () => {
            const whole = dependentPackage('a1').configurations;
            await tree.deliver(whole.filter((document) => document.type !== 'feature' && document.feature === undefined), DEPOT_APP, undefined, whole);
            const core = await planInContext({ configurations: whole }, DEPOT, 'activate', [INVOICING], depotContext([safetyWhoseBillingNeeds({ bundle: DEPOT, label: 'Depot' })]));
            expect([core.problems, activationsOf(core).map((activation) => activation.app)]).toEqual([[], [SAFETY_APP]]);

            await tree.deliver(whole.filter((document) => (document.type === 'feature' ? document._hid === LEDGER : document.feature === LEDGER)), DEPOT_APP, undefined, whole);
            const ledger = await planInContext({ configurations: whole }, DEPOT, 'activate', [INVOICING], depotContext([safetyWhoseBillingNeeds(NEEDS_LEDGER_OF_DEPOT)]));
            expect([ledger.problems, activationsOf(ledger).map((activation) => activation.app)]).toEqual([[], [SAFETY_APP]]);
        });

        // Catalog app, two apps down, needs ledger, which only this run of depot brings.
        it('refuses a need two apps down on a unit only this run brings, at the unit of the run that needs it', async () => {
            const catalog = { ...CATALOG_ENTRY, package: withRequires(CATALOG_ENTRY.package ?? [], MASTERDATA_FEATURE, [NEEDS_LEDGER_OF_DEPOT]) };

            const { plan } = await planDepot([safetyWhoseBillingNeeds(NEEDS_CATALOG), catalog]);

            expect(plan.problems).toEqual([LINES.ledgerOnlyThisRunBrings]);
            expect(plan.coActivations).toEqual([]);
        });

        // A problem of the activation plan of the other app refuses the need on that app, with the
        // app in front. A chosen feature that needs it refuses the run, and nothing is switched on.
        it('names the other app in front of a problem of its activation plan', async () => {
            const { plan } = await planDepot([safetyWhoseBillingNeeds({ bundle: WAREHOUSE, label: 'Warehouse' })]);

            expect(plan.problems).toEqual([`app "Safety net": ${LINES.billingMissingWarehouse}`]);
            expect(featureOf(plan, INVOICING)?.requires?.[0]).toEqual({ ...INVOICING_NEEDS[0], state: 'refused', problem: `app "Safety net": ${LINES.billingMissingWarehouse}` });
            expect(plan.coActivations).toEqual([]);
        });

        it('names every problem of the activation plan of the other app, each with the app in front', async () => {
            const { plan } = await planDepot([safetyWhoseBillingNeeds({ bundle: WAREHOUSE, label: 'Warehouse' }, { bundle: SHIPPING_BUNDLE, label: 'Shipping' })]);

            expect(plan.problems).toEqual([
                `app "Safety net": ${LINES.billingMissingWarehouse}`,
                `app "Safety net": feature "billing" needs "Shipping" (${SHIPPING_BUNDLE}), which this instance does not have — install "Shipping" first`,
            ]);
            expect(plan.coActivations).toEqual([]);
        });

        // An auto root yields to a problem of the activation plan of the other app too: invoicing,
        // on by default here, needs billing, which needs a bundle this instance does not have.
        it('leaves a feature on by default off when the activation plan of the other app has a problem, and switches nothing on there', async () => {
            const shipped = dependentPackage('a1').configurations.map((document) => (document._hid === INVOICING ? { ...document, enabledByDefault: true } : document));

            const plan = await planInContext({ configurations: shipped }, DEPOT, 'install', undefined, depotContext([safetyWhoseBillingNeeds({ bundle: WAREHOUSE, label: 'Warehouse' })]));

            expect(plan.problems).toEqual([]);
            expect([...plan.withheld]).toEqual([INVOICING]);
            expect(unitsOf(plan.features)).toEqual({ invoicing: 'off', ledger: 'off', customsDesk: 'off' });
            expect(featureOf(plan, INVOICING)?.requires?.[0]).toEqual({ ...INVOICING_NEEDS[0], state: 'refused', problem: `app "Safety net": ${LINES.billingMissingWarehouse}` });
            expect(plan.coActivations).toEqual([]);
        });

        // The core of depot needs customs of safety, which safety can switch on. Invoicing, on by
        // default here, needs billing, whose activation plan has a problem. Only invoicing yields:
        // safety is planned again for customs alone and switched on for the core.
        it('leaves only the feature on by default off whose need on another app fails, and switches on there what the core needs', async () => {
            const safety: IOtherAppEntry = {
                ...SAFETY_ENTRY,
                package: withRequires(featurePackage('v2').configurations, BILLING, [{ bundle: SAFETY, feature: TRACKING, label: 'Tracking' }, { bundle: WAREHOUSE, label: 'Warehouse' }]),
                version: '1.2.0',
            };
            const needsCustoms = { bundle: SAFETY, feature: CUSTOMS, label: 'Customs' };
            const shipped = withRequires(dependentPackage('a1').configurations, DEPOT, [...CORE_NEEDS, needsCustoms])
                .map((document) => (document._hid === INVOICING ? { ...document, enabledByDefault: true } : document));

            const plan = await planInContext({ configurations: shipped }, DEPOT, 'install', undefined, depotContext([safety]));

            expect(plan.problems).toEqual([]);
            expect([...plan.withheld]).toEqual([INVOICING]);
            expect(unitsOf(plan.features)).toEqual({ invoicing: 'off', ledger: 'off', customsDesk: 'off' });
            expect(plan.requirements).toEqual([{ bundle: DEPOT, requires: [{ ...CORE_NEEDS[0], state: 'installed' }, { ...needsCustoms, state: 'coActivated', app: SAFETY_APP }] }]);
            expect(featureOf(plan, INVOICING)?.requires?.[0]).toEqual({ ...INVOICING_NEEDS[0], state: 'refused', problem: `app "Safety net": ${LINES.billingMissingWarehouse}` });
            expect(activationsOf(plan)).toEqual([{ app: SAFETY_APP, neededBy: [DEPOT] }]);
            expect(unitsOf(plan.coActivations?.[0]?.plan.features)).toEqual({ tracking: 'installed, selected', billing: 'off', customs: 'off, selected' });
        });

        // The strict check knows the units of what the other apps deliver in the run: ledger points
        // at the field of billing, which only the activation of safety brings.
        it('names a unit of a switched-on app in the strict reference check', async () => {
            const configurations = dependentPackage('a1').configurations.map((document) => (document._hid === DEPOT_HIDS.shipment && document.feature === LEDGER
                ? { ...document, fields: { ledgerNo: DEPOT_HIDS.ledgerNo, invoiceNo: HIDS.invoiceNo } }
                : document));

            const { plan } = await planDepot([SAFETY_ENTRY], [INVOICING], configurations);

            expect(plan.problems).toEqual([LINES.ledgerIntoBilling]);
        });

        // An auto root yields: invoicing, on by default here, needs customs, which safety does not
        // deliver. It stays off, and nothing of safety is switched on for it.
        it('leaves a feature on by default off when its need on another app cannot be met, and switches nothing on there', async () => {
            const shipped = withRequires(dependentPackage('a1').configurations, INVOICING, [...INVOICING_NEEDS, { bundle: SAFETY, feature: CUSTOMS, label: 'Customs' }])
                .map((document) => (document._hid === INVOICING ? { ...document, enabledByDefault: true } : document));
            const context = depotContext([SAFETY_ENTRY]);

            const plan = await planInContext({ configurations: shipped }, DEPOT, 'install', undefined, context);

            expect(plan.problems).toEqual([]);
            expect([...plan.withheld]).toEqual([INVOICING]);
            expect(unitsOf(plan.features)).toEqual({ invoicing: 'off', ledger: 'off', customsDesk: 'off' });
            expect(featureOf(plan, INVOICING)?.requires?.[2]).toEqual({ bundle: SAFETY, feature: CUSTOMS, label: 'Customs', state: 'refused', problem: LINES.customsNotDeliveredForInvoicing });
            expect(plan.coActivations).toEqual([]);
        });
    });

    it('refuses the two packages of the golden through the strict reference check of the plan, and with requires they deliver what the golden recorded', async () => {
        const safety = withoutOwnDocks(stripFeatures(featurePackage('v1').configurations), FEATURE_APP.bundle);
        const shipping = shippingPackage();

        expect((await planInContext({ configurations: safety }, SAFETY, 'install', undefined, soloContext())).problems).toEqual([LINES.safetyProductIntoMasterdata]);
        expect((await planInContext({ configurations: shipping }, SHIPPING_BUNDLE, 'install', undefined, soloContext(SHIPPING_RUNNER))).problems)
            .toEqual([LINES.shippingProductIntoMasterdata, LINES.shippingFormIntoMasterdata]);

        const needsMasterdata = [{ bundle: MASTERDATA, label: 'Masterdata' }];
        const golden = goldenBlocks(Fs.readFileSync(GOLDEN, 'utf-8'));
        const deliveries: Array<{ configurations: Array<ServiceConfiguration>; app: IDeliveringApp; bundleFile: string }> = [
            { configurations: withRequires(safety, SAFETY, needsMasterdata), app: FEATURE_APP, bundleFile: 'safety/safety.bundle.yml' },
            { configurations: withRequires(shipping, SHIPPING_BUNDLE, needsMasterdata), app: SHIPPING_APP, bundleFile: 'shipping/shipping.bundle.yml' },
        ];
        const mask = (text: string): string => maskGeneratedHids(text.split(tree.root()).join('<tree>').split(SIDEBAR_LAYOUT).join('Layout.<system sidebar_right>'));
        for (const [index, delivery] of deliveries.entries()) {
            const result = await runDelivery({ configurations: delivery.configurations, ownBundle: delivery.app.bundle, app: delivery.app, run: 'install', context: soloContext() });
            expect(result.refused).toEqual([]);
            const after = await tree.files();
            expect(after.get(delivery.bundleFile)).toContain(`requires:\n  - bundle: ${MASTERDATA}\n    label: Masterdata\n`);
            const recorded = golden[index];
            expect({ index, changes: result.changes.map((change) => mask(shown(change))) }).toEqual({ index, changes: recorded.changes });
            expect({ index, ran: result.ran.map(mask) }).toEqual({ index, ran: recorded.ran });
            expect({ index, tree: withoutFile(renderChanges(result.before, after, mask), delivery.bundleFile) })
                .toEqual({ index, tree: withoutFile(recorded.tree.join('\n'), delivery.bundleFile) });
        }
    });

    it('leaves a feature on by default off when a requirement cannot be met at a review without a choice, and refuses it when it is chosen', async () => {
        await emptyTree();

        const withheld = await planInContext({ configurations: featurePackage('v1').configurations }, SAFETY, 'install', undefined, soloContext());

        expect(withheld.problems).toEqual([]);
        expect(unitsOf(withheld.features)).toEqual({ tracking: 'off', billing: 'off' });
        expect(featureOf(withheld, TRACKING)?.requires).toEqual([{ bundle: MASTERDATA, label: 'Masterdata', state: 'refused', problem: LINES.trackingMissingMasterdata }]);

        await expectRefused(await runSafety('install', [TRACKING]), [LINES.trackingMissingMasterdata]);
    });

    // An update adopts a feature as already there when a whole object of it lies on the instance
    // without its yml. Such a feature is an auto root, like one on by default: when a requirement
    // cannot be met, it stays off with the refused entry, and the run goes on without it.
    it('leaves off a feature whose objects are already there when a requirement cannot be met, and the update goes on without it', async () => {
        await emptyTree();
        const trackingMenu = featurePackage('v1').configurations.find((document) => document._hid === HIDS.trackingMenu);
        if (trackingMenu === undefined) {
            throw new Error('v1 ships no menu of tracking');
        }
        // Tracking's menu as a whole object of the core, without the key: as a hand-built tree holds it.
        const { feature: _feature, ...menu } = trackingMenu;
        await tree.seed({ [`${BUNDLE_FOLDER}/menus/tracking.menu.yml`]: yaml.dump(menu) });

        const { refused, plan } = await runSafety('update', undefined);

        expect(refused).toEqual([]);
        expect(featureOf(plan, TRACKING)?.selected).toBe(false);
        expect(featureOf(plan, TRACKING)?.requires).toEqual([{ bundle: MASTERDATA, label: 'Masterdata', state: 'refused', problem: LINES.trackingMissingMasterdata }]);
        expect((await tree.files()).has(TRACKING_YML)).toBe(false);
    });

    it('a reconcile of an update adopts billing as already there and pulls in tracking, which billing requires', async () => {
        await installSafety([]);
        const billingMenu = featurePackage('v1').configurations.find((document) => document._hid === HIDS.billingMenu);
        if (billingMenu === undefined) {
            throw new Error('v1 ships no menu of billing');
        }
        // Billing's menu as a whole object of the core, without the key: as a hand-built tree holds it.
        const { feature: _feature, ...menu } = billingMenu;
        await tree.seed({ [`${BUNDLE_FOLDER}/menus/billing.menu.yml`]: yaml.dump(menu) });

        const { refused, plan } = await runSafety('reconcileUpdate', undefined);

        expect(refused).toEqual([]);
        expect(unitsOf(plan.features)).toEqual({ tracking: 'off, selected', billing: 'alreadyThere, selected' });
        expect(featureOf(plan, TRACKING)?.requiredBy).toEqual([BILLING]);
        expect((await tree.files()).has(TRACKING_YML)).toBe(true);
    });

    it('refuses a requirement on an own feature whose yml lies marked deleted', async () => {
        await installSafety([TRACKING]);
        const stored = yaml.load((await tree.files()).get(TRACKING_YML) ?? '') as Record<string, unknown>;
        await tree.seed({ [TRACKING_YML]: yaml.dump({ ...stored, deleted: true }) });

        await expectRefused(await runSafety('update', [BILLING]), [LINES.requiredFeatureMarkedDeleted]);
    });

    // A package that points only into itself and the system has nothing the instance decides. A
    // dock into another bundle needs the instance to name its unit.
    it('reads nothing of the instance for a package that points only into itself, and reads it once for a dock into another bundle', async () => {
        // The DAO reader is the spy of the harness already: its calls are counted from here on.
        const scan = jest.spyOn(MigrationService.getInstance(), 'featureYmlsInTree');
        const live = jest.spyOn(ConfigurationDAO.getInstance(), 'getAll');
        const liveBefore = live.mock.calls.length;
        const ownOnly = shippingPackage().filter((document) => document.bundle !== MASTERDATA);
        const quiet = soloContext(SHIPPING_RUNNER);

        const inside = await planInContext({ configurations: ownOnly }, SHIPPING_BUNDLE, 'install', undefined, quiet);
        const read = [scan.mock.calls.length, live.mock.calls.length - liveBefore];
        scan.mockRestore();

        expect(inside.problems).toEqual([]);
        expect(quiet.reads()).toBe(0);
        expect(read).toEqual([0, 0]);

        const reading = soloContext(SHIPPING_RUNNER);
        const docking = await planInContext({ configurations: shippingPackage() }, SHIPPING_BUNDLE, 'install', undefined, reading);

        expect(reading.reads()).toBe(1);
        expect(docking.problems).toEqual([LINES.shippingProductIntoMasterdata, LINES.shippingFormIntoMasterdata]);
    });

    describe('the strict reference check by run', () => {
        /** v1 of the safety package whose tracking does not require masterdata, though it docks into it. */
        function trackingWithoutRequires(): Array<ServiceConfiguration> {
            return withRequires(featurePackage('v1').configurations, TRACKING, []);
        }

        /** The tree an earlier install of that package with tracking left. */
        async function installedWithoutRequires(): Promise<void> {
            await tree.deliver(handSelected('v1', [TRACKING]).map((document) => (document._hid === TRACKING ? { ...document, requires: [] } : document)), FEATURE_APP, undefined, trackingWithoutRequires());
        }

        it('refuses an install, an update and an activation of a package with a line of the check, whatever is chosen', async () => {
            await expectRefused(await runSafety('install', [], trackingWithoutRequires()), [LINES.trackingIntoMasterdata]);
            await installedWithoutRequires();
            await expectRefused(await runSafety('update', undefined, trackingWithoutRequires()), [LINES.trackingIntoMasterdata]);
            await expectRefused(await runSafety('activate', [BILLING], trackingWithoutRequires()), [LINES.trackingIntoMasterdata]);
        });

        // A package that was consented before keeps working: its line only warns.
        it('lets a reapply and a reconcile of an update go on, and keeps the line of the check as a warning', async () => {
            await installedWithoutRequires();

            for (const run of ['reapply', 'reconcileUpdate'] as const) {
                const result = await runSafety(run, undefined, trackingWithoutRequires());
                expect({ run, refused: result.refused }).toEqual({ run, refused: [] });
                expect({ run, warned: stringsIn(result.plan).includes(LINES.trackingIntoMasterdata) }).toEqual({ run, warned: true });
            }
        });

        it('lets a reconcile of an install go on on a fresh host, and keeps the line of the check as a warning', async () => {
            const result = await runSafety('reconcileInstall', undefined, trackingWithoutRequires());

            expect(result.refused).toEqual([]);
            expect((await tree.files()).has(`${BUNDLE_FOLDER}/menus/orders.menu.yml`)).toBe(true);
            expect(stringsIn(result.plan)).toContain(LINES.trackingIntoMasterdata);
        });
    });
});

/** JSON that shows a key whose value is undefined, which JSON.stringify would drop (as the golden spec renders a change). */
function shown(value: unknown): string {
    return JSON.stringify(value, (_key, entry: unknown) => (entry === undefined ? '<undefined>' : entry));
}

/** The sections of one delivery the golden recorded. */
interface IGoldenBlock {
    changes: Array<string>;
    ran: Array<string>;
    tree: Array<string>;
}

/** The deliveries of the no-feature golden, in their order, each with its sections. */
function goldenBlocks(text: string): Array<IGoldenBlock> {
    const blocks: Array<IGoldenBlock> = [];
    let section: Array<string> | undefined;
    for (const line of text.split('\n')) {
        const block = blocks[blocks.length - 1];
        if (line.startsWith('# ')) {
            blocks.push({ changes: [], ran: [], tree: [] });
            section = undefined;
        } else if (line.startsWith('## ') && block !== undefined) {
            const name = line.slice(3);
            section = name === 'changes' ? block.changes : name === 'ran' ? block.ran : name === 'tree' ? block.tree : undefined;
        } else if (section !== undefined) {
            section.push(line);
        }
    }
    // Each delivery ends with an empty line before the title of the next.
    const trimmed = (lines: Array<string>): Array<string> => {
        const end = lines.length - [...lines].reverse().findIndex((line) => line !== '');
        return lines.slice(0, end > lines.length ? 0 : end);
    };
    return blocks.map((block) => ({ changes: trimmed(block.changes), ran: trimmed(block.ran), tree: trimmed(block.tree) }));
}

/** A rendering of tree changes without the entry of one file. */
function withoutFile(rendered: string, file: string): string {
    const lines = rendered.split('\n');
    const kept: Array<string> = [];
    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        if (line === `- ${file}`) {
            continue;
        }
        if (line === `+ ${file}` || line === `~ ${file}`) {
            // Skip the fenced content: from its opening ~~~ to its closing one.
            index += 1;
            while (index + 1 < lines.length && lines[index + 1] !== '~~~') {
                index += 1;
            }
            index += 1;
            continue;
        }
        kept.push(line);
    }
    return kept.join('\n');
}
