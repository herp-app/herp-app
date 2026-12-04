import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import type { IAppReviewFeature, IConfigChange } from 'herp-types';
import { fixtureHid } from '../../../../test/configTree/configTree.js';
import { breakAfter, otherApps, useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import {
    BILLING, CUSTOMS, FEATURE_APP, FEATURE_NAMES, HIDS, SAFETY, TRACKING, featurePackage, masterdataSeed, type FixtureVersion,
} from '../../../../test/delivery/featurePackage.js';
import type { MigrationProgress } from '../../migrations/MigrationExecutor.js';
import { ACTIVATION_SWITCHES_ON_NOTHING, migrationsOfUnits, type DeliveryRun, type IDeliverySelection } from '../../features/deliverySelection.js';
import type { ServiceConfiguration } from './appConfigurationGroups.js';
import { selectMigrations, validateAppMigrations } from './applyAppMigrations.js';
import { planDelivery } from './deliveryPlan.js';

/**
 * @file The acceptance specs of the delivery of an app with features, at function level: one
 * describe per scenario of a delivery of the versioned feature package (test/delivery/featurePackage.ts)
 * on the delivery harness (test/delivery/deliveryHarness.ts). A run goes the way the run call sites
 * take it: the plan (planDelivery), then, when the plan has no problem, the validation of the
 * selected documents (with the whole package, for the roles), the review, and the apply with the
 * reload. The same scenarios at AppService level are in featureInstall.acceptance.spec.ts.
 *
 * Every scenario keeps at least one unit off, so every test checks what is left out. The tests cover:
 * - the instance reader and planDelivery: the state of each feature in the plan of every scenario,
 *   the migrations an update runs, and a reconcile that delivers the core alone;
 * - the validation per unit: the selected documents of a first install, the same name or the same
 *   hid twice, and the runs of an update and of a retry after a half-applied run;
 * - the requirements of a feature: a choice of billing alone switches on tracking, which billing
 *   requires;
 * - the groups and the review per unit: a review per unit, docks after all owners, no key on an
 *   object a feature docks into, and a reapply that changes nothing;
 * - the migrations of a feature: a feature migration may not run ensureFeature;
 * - the translations of a feature: one merged document per bundle and language, and a conflict
 *   between two units.
 * The trees an earlier run left are set up by hand (`installByHand`: the apply of the core and the
 * named features), so a test of the state of a plan needs planDelivery alone.
 */

const APP = FEATURE_APP;
/** The record of the safety app: the runner of its plans, which a delivery context leaves out. */
const SAFETY_APP = fixtureHid('App', 'app');
const BUNDLE_FOLDER = 'safety';
const TRACKING_FOLDER = `${BUNDLE_FOLDER}/features/tracking`;
const BILLING_FOLDER = `${BUNDLE_FOLDER}/features/billing`;
const CUSTOMS_FOLDER = `${BUNDLE_FOLDER}/features/customs`;
const TRANSLATION_FILE = `${BUNDLE_FOLDER}/translation.safety.de.yml`;
/** A Feature hid this package delivers no feature of: the namesake of tracking in another bundle. */
const UNKNOWN_FEATURE = fixtureHid('Feature', 'featureNamesake');

/** The feature a document delivers: a feature yml its own hid, any other document its key. Undefined for the core. */
function unitOf(document: ServiceConfiguration): string | undefined {
    if (document.type === 'feature') {
        return String(document._hid);
    }
    return typeof document.feature === 'string' && document.feature !== '' ? document.feature : undefined;
}

/** A version of the package with only the core and the named features: what a run of them delivers. */
function handSelected(version: FixtureVersion, on: ReadonlyArray<string>): Array<ServiceConfiguration> {
    return featurePackage(version).configurations.filter((document) => {
        const unit = unitOf(document);
        return unit === undefined || on.includes(unit);
    });
}

/** The document of a version of the package with this hid: the first one, the owner of the fixture. */
function documentOf(version: FixtureVersion, hid: string): ServiceConfiguration {
    const found = featurePackage(version).configurations.find((document) => document._hid === hid);
    if (!found) {
        throw new Error(`${version} delivers no ${hid}`);
    }
    return found;
}

/** Every feature of a plan as `<state>` or `<state>, selected`, by its name. */
function unitsOf(features: ReadonlyArray<IAppReviewFeature>): Record<string, string> {
    return Object.fromEntries(features.map((feature) => [feature.name, feature.selected ? `${feature.state}, selected` : feature.state]));
}

/** The names of a set of feature hids, sorted. */
function namesOf(features: ReadonlySet<string>): Array<string> {
    return [...features].map((hid) => FEATURE_NAMES[hid] ?? hid).sort();
}

/**
 * Every document of a list but the translations. The plan merges the translations of all units into
 * one document per language, so a comparison with a hand-selected package leaves them out.
 */
function withoutTranslations(configurations: ReadonlyArray<ServiceConfiguration>): Array<ServiceConfiguration> {
    return configurations.filter((document) => document.type !== 'translation');
}

/** The generated hids of slots as one mask, so two runs of the same delivery compare byte-equal. */
function masked(files: Map<string, string>): Map<string, string> {
    return new Map([...files].map(([path, content]) => [path, content.replace(/Item\.[0-9a-f]{24}/g, 'Item.<generated>')]));
}

/** The result of one delivery run. */
interface IRunResult {
    /** The problems that refused the run before the first write: the plan's, else the validation's. */
    refused: Array<string>;
    plan: IDeliverySelection;
    /** What the review said, one entry per selected document. Empty when refused. */
    changes: Array<IConfigChange>;
    /** The operations that ran. Empty when refused. */
    ran: Array<string>;
}

describe('the delivery of an app with features (acceptance, function level)', () => {
    const tree = useDeliveryTree('feature-delivery');

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
    });

    /**
     * A run as the call sites take it: plan, then validation, review and apply (of the selected
     * documents, each with the whole package they are a selection of), and the reload.
     */
    async function runDelivery(version: FixtureVersion, run: DeliveryRun, chosen?: unknown, onOperation?: MigrationProgress, configurations?: Array<ServiceConfiguration>): Promise<IRunResult> {
        const shipped = featurePackage(version);
        const whole = configurations ?? shipped.configurations;
        const plan = await planDelivery({ configurations: whole }, SAFETY, run, chosen, otherApps({ runner: SAFETY_APP, apps: [] }));
        if (plan.problems.length > 0) {
            return { refused: plan.problems, plan, changes: [], ran: [] };
        }
        const refused = await tree.validate(plan.configurations, SAFETY, whole);
        if (refused.length > 0) {
            return { refused, plan, changes: [], ran: [] };
        }
        const changes = await tree.review(plan.configurations, SAFETY, whole);
        const ran = await tree.deliver(plan.configurations, APP, onOperation, whole);
        return { refused: [], plan, changes, ran };
    }

    /** The plan of a run on the tree as it is. */
    async function planOf(version: FixtureVersion, run: DeliveryRun, chosen?: unknown): Promise<IDeliverySelection> {
        const shipped = featurePackage(version);
        return planDelivery({ configurations: shipped.configurations }, SAFETY, run, chosen, otherApps({ runner: SAFETY_APP, apps: [] }));
    }

    /** The tree an earlier run of the core and these features left, written by the apply. */
    async function installByHand(version: FixtureVersion, on: ReadonlyArray<string>): Promise<void> {
        await tree.deliver(handSelected(version, on), APP);
    }

    /** The paths of the tree below a folder, sorted. */
    async function filesBelow(folder: string): Promise<Array<string>> {
        return [...(await tree.files()).keys()].filter((path) => path.startsWith(`${folder}/`));
    }

    /** The strings of the translation file of the bundle. */
    async function translationKeys(): Promise<Array<string>> {
        const content = (await tree.files()).get(TRANSLATION_FILE);
        if (content === undefined) {
            return [];
        }
        const stored = yaml.load(content) as { strings?: Record<string, string> };
        return Object.keys(stored.strings ?? {}).sort();
    }

    /** The keys of the strings of the translation file of the bundle, in the order of the file. */
    async function translationKeyOrder(): Promise<Array<string>> {
        const content = (await tree.files()).get(TRANSLATION_FILE);
        const stored = content === undefined ? {} : yaml.load(content) as { strings?: Record<string, string> };
        return Object.keys(stored.strings ?? {});
    }

    /** The keys of the strings of every translation a plan delivers, in their order. */
    function planKeyOrder(plan: IDeliverySelection): Array<Array<string>> {
        return plan.configurations
            .filter((document) => document.type === 'translation')
            .map((document) => Object.keys((document.strings ?? {}) as Record<string, string>));
    }

    /** The document of a yml in the tree. */
    async function stored(file: string): Promise<Record<string, unknown> | undefined> {
        const content = (await tree.files()).get(file);
        return content === undefined ? undefined : yaml.load(content) as Record<string, unknown>;
    }

    /** Empty the tree and seed masterdata again, then reload: a fresh host. */
    async function freshTree(): Promise<void> {
        for (const entry of await Fs.promises.readdir(tree.root())) {
            await Fs.promises.rm(Path.join(tree.root(), entry), { recursive: true, force: true });
        }
        await tree.seed(masterdataSeed());
        await tree.reload();
    }

    describe('a first install without a choice: tracking on by default, billing off', () => {
        it('plans the core and tracking, lists billing as off, and runs no feature migration', async () => {
            const plan = await planOf('v1', 'install');

            expect(plan.problems).toEqual([]);
            expect(unitsOf(plan.features)).toEqual({ tracking: 'off, selected', billing: 'off' });
            expect(withoutTranslations(plan.configurations)).toEqual(withoutTranslations(handSelected('v1', [TRACKING])));
            expect(JSON.stringify(plan.configurations)).not.toContain('Abrechnung');
            // Tracking is switched on now: like on a first install, it runs no migration.
            expect(namesOf(plan.runFeatures)).toEqual([]);
        });

        it('validates the selected documents', async () => {
            const plan = await planOf('v1', 'install');

            expect(await tree.validate(plan.configurations, SAFETY)).toEqual([]);
        });

        it('reviews every selected document by its unit: the core order is a create, the docks of tracking are docks', async () => {
            const { refused, plan, changes } = await runDelivery('v1', 'install');

            expect(refused).toEqual([]);
            expect(changes).toHaveLength(plan.configurations.length);
            expect(changes.map((change) => change.hid)).not.toEqual(expect.arrayContaining([BILLING]));
            expect(changes.filter((change) => [HIDS.invoiceNo, HIDS.billingMenu].includes(change.hid))).toEqual([]);
            const changeOf = (match: (document: ServiceConfiguration) => boolean): IConfigChange => changes[plan.configurations.findIndex(match)];
            expect(changeOf((document) => document._hid === HIDS.order && document.feature === undefined)).toEqual({ hid: HIDS.order, kind: 'create' });
            expect(changeOf((document) => document._hid === HIDS.order && document.feature === TRACKING)).toEqual({ hid: HIDS.order, kind: 'update', dock: true, feature: TRACKING });
            expect(changeOf((document) => document._hid === HIDS.product)).toEqual({ hid: HIDS.product, kind: 'update', dock: true, feature: TRACKING });
            expect(changeOf((document) => document._hid === HIDS.ordersMenu)).toEqual({ hid: HIDS.ordersMenu, kind: 'create' });
            expect(changeOf((document) => document._hid === HIDS.trackingMenu)).toEqual({ hid: HIDS.trackingMenu, kind: 'create', feature: TRACKING });
            // A change of the core has no key `feature` at all, not even one set to undefined.
            const coreChanges = changes.filter((_change, position) => plan.configurations[position].type !== 'feature' && plan.configurations[position].feature === undefined);
            expect(coreChanges.length).toBeGreaterThan(0);
            expect(coreChanges.filter((change) => 'feature' in change)).toEqual([]);
        });

        it('runs the bundle, then the yml of tracking before any document, then the docks of tracking last, and nothing of billing', async () => {
            const { refused, ran } = await runDelivery('v1', 'install');

            expect(refused).toEqual([]);
            expect(ran.slice(0, 2)).toEqual(['ensureBundle safety', 'ensureFeature tracking']);
            expect(ran.filter((line) => /billing|invoiceNo/.test(line))).toEqual([]);
            expect(ran.slice(-2).sort()).toEqual([
                `ensureFieldInEntity order · ${HIDS.trackingCode} · trackingCode`,
                `ensureFieldInEntity product · ${HIDS.trackingCode} · trackingCode`,
            ].sort());
        });

        it('writes the core and features/tracking, no billing folder, and no key on the objects tracking docks into', async () => {
            const { refused } = await runDelivery('v1', 'install');

            expect(refused).toEqual([]);
            expect(await filesBelow(BUNDLE_FOLDER)).toEqual([
                `${BUNDLE_FOLDER}/entities/order.entity.yml`,
                `${TRACKING_FOLDER}/fields/trackingCode.field.yml`,
                `${TRACKING_FOLDER}/forms/trackingForm.form.yml`,
                `${TRACKING_FOLDER}/menus/tracking.menu.yml`,
                `${TRACKING_FOLDER}/tracking.feature.yml`,
                `${BUNDLE_FOLDER}/fields/note.field.yml`,
                `${BUNDLE_FOLDER}/menus/orders.menu.yml`,
                `${BUNDLE_FOLDER}/safety.bundle.yml`,
                TRANSLATION_FILE,
            ]);
            expect(await tree.ymlKey(`${BUNDLE_FOLDER}/entities/order.entity.yml`)).toBe('no key');
            expect((await stored(`${BUNDLE_FOLDER}/entities/order.entity.yml`))?.fields).toEqual({ note: HIDS.note, trackingCode: HIDS.trackingCode });
            expect(await tree.ymlKey('masterdata/entities/product.entity.yml')).toBe('no key');
            expect((await stored('masterdata/entities/product.entity.yml'))?.fields).toEqual({ title: HIDS.title, trackingCode: HIDS.trackingCode });
        });

        it('merges the translations of the core and tracking into one document, without billing', async () => {
            const { refused, plan, changes } = await runDelivery('v1', 'install');

            expect(refused).toEqual([]);
            const translations = plan.configurations.filter((document) => document.type === 'translation');
            expect(translations).toEqual([{
                _hid: HIDS.coreTranslation, type: 'translation', bundle: SAFETY, language: 'de', strings: { Orders: 'Aufträge', Tracking: 'Sendungsverfolgung' },
            }]);
            expect(changes.filter((change) => change.hid.startsWith('Translation.'))).toEqual([{ hid: HIDS.coreTranslation, kind: 'create' }]);
            expect(await translationKeys()).toEqual(['Orders', 'Tracking']);
            // One translation per bundle and language, with the strings of the core first. toEqual
            // does not see the order of keys, so the order is checked on its own.
            expect(planKeyOrder(plan)).toEqual([['Orders', 'Tracking']]);
            expect(await translationKeyOrder()).toEqual(['Orders', 'Tracking']);
            expect(await tree.ymlKey(TRANSLATION_FILE)).toBe('no key');
        });
    });

    describe('the same package again', () => {
        it('plans from the tree: tracking installed, billing off, for a reapply, a reinstall and an update', async () => {
            await installByHand('v1', [TRACKING]);

            for (const run of ['reapply', 'install', 'update', 'reconcileUpdate'] as const) {
                const plan = await planOf('v1', run);
                expect({ run, problems: plan.problems, units: unitsOf(plan.features), runFeatures: namesOf(plan.runFeatures) })
                    .toEqual({ run, problems: [], units: { tracking: 'installed, selected', billing: 'off' }, runFeatures: ['tracking'] });
                expect(withoutTranslations(plan.configurations)).toEqual(withoutTranslations(handSelected('v1', [TRACKING])));
            }
        });

        it('reapplies with every change unchanged, runs no operation and leaves the tree byte-equal', async () => {
            expect((await runDelivery('v1', 'install')).refused).toEqual([]);
            const before = await tree.files();

            const again = await runDelivery('v1', 'reapply');

            expect(again.refused).toEqual([]);
            expect(again.changes.filter((change) => change.kind !== 'unchanged')).toEqual([]);
            expect(again.ran).toEqual([]);
            expect(await tree.files()).toEqual(before);
            expect(await filesBelow(BILLING_FOLDER)).toEqual([]);
        });
    });

    describe('an update to v2, which adds customs', () => {
        it('plans customs and billing as off and runs the 1.2.0 migrations of the core and tracking only', async () => {
            await installByHand('v1', [TRACKING]);

            const plan = await planOf('v2', 'update');

            expect(plan.problems).toEqual([]);
            // A feature that is not installed is 'off', also when it is new.
            expect(unitsOf(plan.features)).toEqual({ tracking: 'installed, selected', billing: 'off', customs: 'off' });
            expect(namesOf(plan.runFeatures)).toEqual(['tracking']);
            expect(selectMigrations(migrationsOfUnits(featurePackage('v2').migrations, plan.runFeatures), { from: '1.1.0', to: '1.2.0' }).map((migration) => migration.label)).toEqual(['core 1.2.0', 'tracking 1.2.0']);
        });

        it('writes nothing of customs or billing, translation keys included', async () => {
            expect((await runDelivery('v1', 'install')).refused).toEqual([]);

            const { refused, changes } = await runDelivery('v2', 'update');

            expect(refused).toEqual([]);
            expect(changes.filter((change) => [CUSTOMS, BILLING, HIDS.customsCode, HIDS.customsMenu, HIDS.invoiceNo, HIDS.billingMenu].includes(change.hid))).toEqual([]);
            expect(await filesBelow(CUSTOMS_FOLDER)).toEqual([]);
            expect(await filesBelow(BILLING_FOLDER)).toEqual([]);
            expect(await translationKeys()).toEqual(['Orders', 'Tracking']);
        });
    });

    describe('a later activation of billing (customs stays off)', () => {
        it('plans billing as chosen now, keeps customs off, and runs no migration of billing', async () => {
            await installByHand('v2', [TRACKING]);

            const plan = await planOf('v2', 'activate', [BILLING]);

            expect(plan.problems).toEqual([]);
            // A feature that is not installed is 'off', also when it is new.
            expect(unitsOf(plan.features)).toEqual({ tracking: 'installed, selected', billing: 'off, selected', customs: 'off' });
            expect(namesOf(plan.runFeatures)).toEqual(['tracking']);
            expect(plan.configurations.some((document) => unitOf(document) === CUSTOMS)).toBe(false);
        });

        it('creates only the documents of billing, writes its yml first, and docks it into tracking\'s form', async () => {
            expect((await runDelivery('v2', 'install')).refused).toEqual([]);

            const { refused, plan, changes, ran } = await runDelivery('v2', 'activate', [BILLING]);

            expect(refused).toEqual([]);
            const kinds = plan.configurations
                .map((document, index) => ({ document, change: changes[index] }))
                .filter(({ document }) => document.type !== 'translation')
                .map(({ document, change }) => `${String(document.type)} ${String(document.name)}${unitOf(document) === BILLING ? ' (billing)' : ''}: ${change.kind}${change.dock ? ' dock' : ''}`);
            expect(kinds.filter((line) => !/: unchanged( dock)?$/.test(line))).toEqual([
                'feature billing (billing): create',
                'field invoiceNo (billing): create',
                'menu billing (billing): create',
                'form trackingForm (billing): update dock',
            ]);
            expect(ran[0]).toBe('ensureFeature billing');
            const form = await stored(`${TRACKING_FOLDER}/forms/trackingForm.form.yml`);
            expect(JSON.stringify(form)).toContain(HIDS.invoiceNo);
            expect(await filesBelow(CUSTOMS_FOLDER)).toEqual([]);
        });

        it('adds the string of billing to the one translation document as an update', async () => {
            expect((await runDelivery('v2', 'install')).refused).toEqual([]);

            const { refused, plan, changes } = await runDelivery('v2', 'activate', [BILLING]);

            expect(refused).toEqual([]);
            expect(plan.configurations.filter((document) => document.type === 'translation').map((document) => document._hid)).toEqual([HIDS.coreTranslation]);
            expect(changes.filter((change) => change.hid.startsWith('Translation.'))).toEqual([{ hid: HIDS.coreTranslation, kind: 'update' }]);
            expect(await translationKeys()).toEqual(['Billing', 'Orders', 'Tracking']);
            // The strings of the core first, then the features in package order. The writer keeps
            // the order of the file and appends the new key.
            expect(planKeyOrder(plan)).toEqual([['Orders', 'Tracking', 'Billing']]);
            expect(await translationKeyOrder()).toEqual(['Orders', 'Tracking', 'Billing']);
        });
    });

    // A whole object of a feature on the instance makes the feature count as installed: an update
    // shows it as already there, writes its yml and sets the key on its objects. Docks do not count.
    describe('billing\'s objects lie on the instance without its yml (customs stays off)', () => {
        /** Billing's menu and field as whole objects in core folders, as a hand-built tree holds them. */
        async function seedBillingObjects(): Promise<void> {
            const billing = featurePackage('v2').configurations.filter((document) => [HIDS.billingMenu, HIDS.invoiceNo].includes(String(document._hid)));
            const files: Record<string, string> = {};
            for (const { feature: _feature, ...document } of billing) {
                const folder = document.type === 'menu' ? 'menus' : 'fields';
                files[`${BUNDLE_FOLDER}/${folder}/${String(document.name)}.${String(document.type)}.yml`] = yaml.dump(document);
            }
            await tree.seed(files);
        }

        it('plans billing as already there and selected; it runs the migrations of the update', async () => {
            await installByHand('v2', [TRACKING]);
            await seedBillingObjects();

            const plan = await planOf('v2', 'update');

            expect(plan.problems).toEqual([]);
            // A feature that is not installed is 'off', also when it is new.
            expect(unitsOf(plan.features)).toEqual({ tracking: 'installed, selected', billing: 'alreadyThere, selected', customs: 'off' });
            // A feature that is already there runs the migrations of the update: its objects have the old shape.
            expect(namesOf(plan.runFeatures)).toEqual(['billing', 'tracking']);
        });

        // A writer never moves a file: the objects keep their place in the core folders.
        it('writes billing\'s yml first and sets the key in the files where they lie', async () => {
            expect((await runDelivery('v2', 'install')).refused).toEqual([]);
            await seedBillingObjects();

            const { refused, ran } = await runDelivery('v2', 'update');

            expect(refused).toEqual([]);
            const billingLines = ran.filter((line) => /billing|invoiceNo/.test(line));
            expect(billingLines[0]).toBe('ensureFeature billing');
            // The writers append a new key to a stored document (featureKey.writers.spec).
            expect(await tree.ymlKey(`${BUNDLE_FOLDER}/menus/billing.menu.yml`)).toBe(`${BILLING} after action`);
            expect(await tree.ymlKey(`${BUNDLE_FOLDER}/fields/invoiceNo.field.yml`)).toBe(`${BILLING} after label`);
            expect(await filesBelow(BILLING_FOLDER)).toEqual([`${BILLING_FOLDER}/billing.feature.yml`]);
            expect(await filesBelow(CUSTOMS_FOLDER)).toEqual([]);
        });

        /** A document of billing that is no object of billing, live on the instance: a translation of its hid. */
        async function seedBillingTranslationOnly(): Promise<void> {
            await tree.seed({
                [`${BUNDLE_FOLDER}/translation.safety.en.yml`]: yaml.dump({ _hid: HIDS.billingTranslation, type: 'translation', bundle: SAFETY, language: 'en', strings: { Billing: 'Billing' } }),
            });
        }

        // The counter-cases: a dock of billing (its placement in tracking's form
        // has the hid of tracking's form, which is live) and a translation do not adopt billing.
        it('keeps billing off when only its dock and its translation have live hids', async () => {
            await installByHand('v2', [TRACKING]);
            await seedBillingTranslationOnly();
            const live = new Set((await tree.instance()).map((document) => String(document._hid)));
            expect([live.has(HIDS.trackingForm), live.has(HIDS.billingTranslation)]).toEqual([true, true]);

            const plan = await planOf('v2', 'update');

            expect(plan.problems).toEqual([]);
            // A feature that is not installed is 'off', also when it is new.
            expect(unitsOf(plan.features)).toEqual({ tracking: 'installed, selected', billing: 'off', customs: 'off' });
        });

        it('writes nothing of billing when only its dock and its translation have live hids', async () => {
            expect((await runDelivery('v2', 'install')).refused).toEqual([]);
            await seedBillingTranslationOnly();

            const { refused } = await runDelivery('v2', 'update');

            expect(refused).toEqual([]);
            expect(await filesBelow(BILLING_FOLDER)).toEqual([]);
            expect([...(await tree.files()).keys()].filter((path) => path.includes('invoiceNo'))).toEqual([]);
        });
    });

    describe('an update to v3: tracking\'s menu goes back to the core', () => {
        it('reviews the menu as an update, takes the key out, leaves the file where it lies, and keeps the units', async () => {
            expect((await runDelivery('v2', 'install')).refused).toEqual([]);

            const { refused, plan, changes } = await runDelivery('v3', 'update');

            expect(refused).toEqual([]);
            expect(changes[plan.configurations.findIndex((document) => document._hid === HIDS.trackingMenu)]).toEqual({ hid: HIDS.trackingMenu, kind: 'update' });
            expect(await tree.ymlKey(`${TRACKING_FOLDER}/menus/tracking.menu.yml`)).toBe('no key');
            expect((await tree.files()).has(`${BUNDLE_FOLDER}/menus/tracking.menu.yml`)).toBe(false);
            // A feature that is not installed is 'off', also when it is new.
            expect(unitsOf(plan.features)).toEqual({ tracking: 'installed, selected', billing: 'off', customs: 'off' });
            expect(await filesBelow(BILLING_FOLDER)).toEqual([]);
        });
    });

    describe('a half-applied run', () => {
        // The disk says installed while the DAO is stale.
        it('after a break right after tracking\'s yml, plans tracking as installed and fixed on', async () => {
            await expect(tree.apply(handSelected('v1', [TRACKING]), APP, breakAfter('ensureFeature', 'tracking'))).rejects.toThrow(/broken on purpose after ensureFeature tracking/);
            expect((await tree.files()).has(`${TRACKING_FOLDER}/tracking.feature.yml`)).toBe(true);
            expect((await tree.instance()).some((document) => document._hid === TRACKING)).toBe(false);

            const plan = await planOf('v1', 'install', []);

            expect(plan.problems).toEqual([]);
            expect(unitsOf(plan.features)).toEqual({ tracking: 'installed, selected', billing: 'off' });
            expect(withoutTranslations(plan.configurations)).toEqual(withoutTranslations(handSelected('v1', [TRACKING])));
        });

        it('a first install broken after tracking\'s yml, then installed again, gives the tree of an unbroken install', async () => {
            expect((await runDelivery('v1', 'install')).refused).toEqual([]);
            const unbroken = masked(await tree.files());
            await freshTree();

            await expect(runDelivery('v1', 'install', undefined, breakAfter('ensureFeature', 'tracking'))).rejects.toThrow(/broken on purpose after ensureFeature tracking/);
            expect((await tree.files()).has(`${TRACKING_FOLDER}/tracking.feature.yml`)).toBe(true);
            const retry = await runDelivery('v1', 'install', [TRACKING]);

            expect(retry.refused).toEqual([]);
            expect(masked(await tree.files())).toEqual(unbroken);
        });

        // Billing's yml makes it installed, so a second activation of it alone switches on
        // nothing and is refused. A reapply repairs the rest.
        it('an activation broken after billing\'s yml is repaired by a reapply (customs stays off)', async () => {
            expect((await runDelivery('v2', 'install')).refused).toEqual([]);

            await expect(runDelivery('v2', 'activate', [BILLING], breakAfter('ensureFeature', 'billing'))).rejects.toThrow(/broken on purpose after ensureFeature billing/);
            const again = await runDelivery('v2', 'activate', [BILLING]);
            expect(again.refused).toEqual([ACTIVATION_SWITCHES_ON_NOTHING]);
            const repaired = await runDelivery('v2', 'reapply');

            expect(repaired.refused).toEqual([]);
            expect(await filesBelow(BILLING_FOLDER)).toEqual([
                `${BILLING_FOLDER}/billing.feature.yml`,
                `${BILLING_FOLDER}/fields/invoiceNo.field.yml`,
                `${BILLING_FOLDER}/menus/billing.menu.yml`,
            ]);
            expect(JSON.stringify(await stored(`${TRACKING_FOLDER}/forms/trackingForm.form.yml`))).toContain(HIDS.invoiceNo);
            expect(await filesBelow(CUSTOMS_FOLDER)).toEqual([]);
        });
    });

    describe('a choice never switches a feature off', () => {
        // A choice switches on only. A reinstall whose choice leaves out
        // tracking, while tracking's yml still lies in the tree, keeps it.
        it('keeps an installed feature that the choice leaves out', async () => {
            await installByHand('v1', [TRACKING]);

            for (const run of ['install', 'update'] as const) {
                const plan = await planOf('v1', run, []);
                expect({ run, problems: plan.problems, units: unitsOf(plan.features) })
                    .toEqual({ run, problems: [], units: { tracking: 'installed, selected', billing: 'off' } });
            }
        });

        it('refuses a choice naming a feature the package does not deliver, before the first write', async () => {
            const before = await tree.files();

            const { refused, ran } = await runDelivery('v1', 'install', [UNKNOWN_FEATURE]);

            expect(refused).toEqual([`This app delivers no feature "${UNKNOWN_FEATURE}"`]);
            expect(ran).toEqual([]);
            expect(await tree.files()).toEqual(before);
        });

        it('refuses a choice that is no list of feature hids', async () => {
            expect((await runDelivery('v1', 'install', 'tracking')).refused).toEqual(['features is not a list of feature hids: "tracking"']);
            expect((await runDelivery('v1', 'install', ['tracking'])).refused).toEqual(['features[0] "tracking" is not the hid of a feature']);
        });
    });

    describe('the delivery checks', () => {
        it('refuses two units that give one translation key different values, before the first write', async () => {
            const configurations = featurePackage('v1').configurations.map((document) => (
                document._hid === HIDS.trackingTranslation ? { ...document, strings: { Orders: 'Bestellungen', Tracking: 'Sendungsverfolgung' } } : document
            ));
            const before = await tree.files();

            const { refused } = await runDelivery('v1', 'install', undefined, undefined, configurations);

            expect(refused).toHaveLength(1);
            expect(refused[0]).toMatch(/Orders/);
            expect(refused[0]).toMatch(/tracking/);
            expect(await tree.files()).toEqual(before);
        });

        it('refuses two documents with the same type, bundle and name but another hid', async () => {
            const other = fixtureHid('Menu', 'menu');
            const configurations = [
                ...featurePackage('v1').configurations,
                { _hid: other, type: 'menu', bundle: SAFETY, name: 'orders', label: 'Orders again', action: { _hid: fixtureHid('Field_block_619f681c87672b759323153f_custom', 'menu'), custom: 'orders' } },
            ];

            const { refused } = await runDelivery('v1', 'install', undefined, undefined, configurations);

            expect(refused).toHaveLength(1);
            expect(refused[0]).toContain('"orders"');
            expect(refused[0]).toContain(other);
        });

        it('refuses the hid of an installed document under another name', async () => {
            await installByHand('v1', [TRACKING]);
            const configurations = featurePackage('v1').configurations.map((document) => (
                document._hid === HIDS.ordersMenu ? { ...document, name: 'orderList' } : document
            ));

            const { refused } = await runDelivery('v1', 'update', undefined, undefined, configurations);

            expect(refused).toHaveLength(1);
            expect(refused[0]).toContain(HIDS.ordersMenu);
            expect(refused[0]).toContain('orderList');
        });

        // Billing docks into tracking's form and requires tracking, which is neither chosen nor
        // installed: the choice of billing switches tracking on too.
        it('delivers tracking too when billing, which requires it, is chosen alone (customs stays off)', async () => {
            const { refused, plan, ran } = await runDelivery('v2', 'install', [BILLING]);

            expect(refused).toEqual([]);
            expect(unitsOf(plan.features)).toEqual({ tracking: 'off, selected', billing: 'off, selected', customs: 'off' });
            expect(plan.features.find((feature) => feature.hid === TRACKING)?.requiredBy).toEqual([BILLING]);
            expect(ran).toEqual(expect.arrayContaining(['ensureFeature tracking', 'ensureFeature billing']));
            expect(JSON.stringify(await stored(`${TRACKING_FOLDER}/forms/trackingForm.form.yml`))).toContain(HIDS.invoiceNo);
        });

        it('refuses a feature migration that runs ensureFeature', async () => {
            const shipped = featurePackage('v1');
            const migrations = shipped.migrations.map((migration) => (
                migration.feature === TRACKING ? { ...migration, operations: [{ action: 'ensureFeature' as const, params: { bundle: 'safety', name: 'tracking', _hid: TRACKING, label: 'Tracking' } }] } : migration
            ));

            await expect(validateAppMigrations(migrations, shipped.configurations)).rejects.toThrow(/ensureFeature/);
        });
    });

    describe('a feature whose yml lies marked deleted', () => {
        /** Billing's yml marked deleted, and its menu as a whole object, which would adopt it otherwise. */
        async function seedDeletedBilling(): Promise<void> {
            const yml = documentOf('v1', BILLING);
            const { feature: _feature, ...menu } = documentOf('v1', HIDS.billingMenu);
            await tree.seed({
                [`${BILLING_FOLDER}/billing.feature.yml`]: yaml.dump({ ...yml, deleted: true }),
                [`${BUNDLE_FOLDER}/menus/billing.menu.yml`]: yaml.dump(menu),
            });
        }

        it('shows it as marked deleted, never adopts it, and refuses a choice of it naming the path', async () => {
            await installByHand('v1', [TRACKING]);
            await seedDeletedBilling();

            const plan = await planOf('v1', 'update');
            expect(plan.problems).toEqual([]);
            expect(unitsOf(plan.features)).toEqual({ tracking: 'installed, selected', billing: 'markedDeleted' });

            const before = await tree.files();
            const { refused } = await runDelivery('v1', 'update', [BILLING]);
            expect(refused).toEqual([`feature "billing" lies marked deleted in ${BILLING_FOLDER}/billing.feature.yml — remove the file or the flag first`]);
            expect(await tree.files()).toEqual(before);
        });
    });

    describe('a reconcile never applies enabledByDefault', () => {
        it('plans tracking off on a fresh host, and ignores a choice', async () => {
            for (const chosen of [undefined, [BILLING]]) {
                const plan = await planOf('v1', 'reconcileInstall', chosen);
                expect({ chosen, problems: plan.problems, units: unitsOf(plan.features) })
                    .toEqual({ chosen, problems: [], units: { tracking: 'off', billing: 'off' } });
                expect(plan.configurations.some((document) => unitOf(document) !== undefined)).toBe(false);
            }
        });

        // The core alone passes the validation and the grouping of a package without features.
        it('delivers the core alone on a fresh host', async () => {
            const { refused } = await runDelivery('v1', 'reconcileInstall');

            expect(refused).toEqual([]);
            expect(await filesBelow(`${BUNDLE_FOLDER}/features`)).toEqual([]);
            expect((await tree.files()).has(`${BUNDLE_FOLDER}/menus/orders.menu.yml`)).toBe(true);
            expect(JSON.stringify(await stored('masterdata/entities/product.entity.yml'))).not.toContain('trackingCode');
        });
    });
});
