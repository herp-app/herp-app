import * as yaml from 'js-yaml';
import type { IAppMigration } from 'herp-types';
import { fixtureHid } from '../../../test/configTree/configTree.js';
import { DEPOT, INVOICING, LEDGER, WAREHOUSE, dependentPackage } from '../../../test/delivery/dependentPackage.js';
import {
    BILLING, CUSTOMS, FEATURE_NAMES, HIDS, MASTERDATA, SAFETY, SIDEBAR_LAYOUT, TRACKING, featurePackage, masterdataSeed, withRequires, type FixtureVersion,
} from '../../../test/delivery/featurePackage.js';
import type { DeliveredDocument } from './deliveryUnits.js';
import { deliveryUnitsOf } from './deliveryUnits.js';
import {
    ACTIVATION_SWITCHES_ON_NOTHING, ALREADY_THERE_FEATURES_RUN_MIGRATIONS, checkFeatureChoice, featureStatesOf, liveKey, migrationsOfUnits, selectDelivery, strictLinesRefuse,
    type DeliveryRun, type IDeliveryInstance, type IDeliverySelection,
} from './deliverySelection.js';
import type { IBundleApp } from './requirementResolution.js';

/**
 * @file Specs of the selection of a delivery (deliverySelection.ts): which units of a package a run
 * delivers. A feature is on when it is installed (its yml lies live in the tree, in its bundle),
 * already there (a whole object it owns lies on the instance, same hid, same bundle), chosen,
 * or on by default at a reviewed install without a choice. Reconcile, update and reapply never default, and reapply keeps only
 * what is installed. A unit goes in or out whole: its feature yml, its documents, its docks and its
 * translations. The fixture is the versioned feature package of the delivery specs (test/delivery).
 * An activation switches on a chosen feature that is off or already there. A feature that is on
 * also switches on the features of its package it requires. The migrations run for the installed
 * features, the ones already there (also one that stays off), and one marked deleted that still
 * owns a live object. Those of them whose whole objects are not all live, or that stay off, are the
 * incomplete features.
 *
 * Every entry of `requires` is resolved: how this instance meets it. The lines of the strict
 * reference check stay a list of their own, and refuse only the runs strictLinesRefuse names.
 * A feature the run switches on by itself (on by default, or already there) stays off when a
 * requirement of it cannot be met (withheld). A need on a feature of another installed app goes to
 * the plan.
 *
 * Three rules are pinned here as well:
 * - a feature adopted because its objects are already there runs the app migrations of the update
 *   range.
 * - the update review shows 'off' for every feature that is not installed, also a new one.
 * - the lines of the strict reference check refuse an install, an update and an activation. A
 *   reapply and a reconcile go on with them.
 */

/** What every instance holds that the package docks into: the masterdata bundle of another app. */
const MASTERDATA_HIDS = [MASTERDATA, HIDS.product, HIDS.title, HIDS.productForm];

/** The documents of masterdata, as the instance holds them. */
const MASTERDATA_DOCUMENTS: ReadonlyArray<Record<string, unknown>> = Object.values(masterdataSeed()).map((content) => yaml.load(content) as Record<string, unknown>);

/** The app of the safety package, as another app of a run of depot. */
const SAFETY_APP: IBundleApp = { hid: fixtureHid('App', 'app'), label: 'Safety net', installed: true };

/** Every run a selection is made for. */
const RUNS: ReadonlyArray<DeliveryRun> = ['install', 'reconcileInstall', 'update', 'reconcileUpdate', 'reapply', 'activate'];

/** Where the writer files the yml of a feature of safety. */
function ymlPathOf(feature: string): string {
    const name = FEATURE_NAMES[feature];
    return `safety/features/${name}/${name}.feature.yml`;
}

/**
 * An instance: installed and deleted-marked feature ymls of safety, ymls of another bundle, live
 * objects of safety and of masterdata, the documents of masterdata. It knows no system object and
 * no app of any bundle.
 */
function instance(state: { installed?: Array<string>; deleted?: Array<string>; elsewhere?: Array<string>; live?: Array<string>; elsewhereLive?: Array<string> } = {}): IDeliveryInstance {
    return {
        documents: MASTERDATA_DOCUMENTS,
        isSystem: () => false,
        appsOfBundle: () => [],
        featureYmls: [
            ...(state.installed ?? []).map((hid) => ({ hid, bundle: SAFETY, deleted: false, path: ymlPathOf(hid) })),
            ...(state.deleted ?? []).map((hid) => ({ hid, bundle: SAFETY, deleted: true, path: ymlPathOf(hid) })),
            ...(state.elsewhere ?? []).map((hid) => ({ hid, bundle: MASTERDATA, deleted: false, path: `masterdata/features/x/${FEATURE_NAMES[hid]}.feature.yml` })),
        ],
        live: new Set([
            ...MASTERDATA_HIDS.map((hid) => liveKey(hid, hid === MASTERDATA ? undefined : MASTERDATA)),
            ...(state.live ?? []).map((hid) => liveKey(hid, SAFETY)),
            ...(state.elsewhereLive ?? []).map((hid) => liveKey(hid, MASTERDATA)),
        ]),
    };
}

/** The name of the unit a document of the fixture belongs to, read from the fixture's own keys. */
function unitNameOf(document: DeliveredDocument): string {
    if (document.type === 'feature') {
        return FEATURE_NAMES[String(document._hid)];
    }
    return document.feature ? FEATURE_NAMES[String(document.feature)] : 'core';
}

/** A list of documents as lines a failure can be read by. */
function shown(configurations: ReadonlyArray<DeliveredDocument>): Array<string> {
    return configurations.map((document) => `${String(document.type)} ${String(document.name ?? document.language)} [${unitNameOf(document)}]`);
}

/**
 * The documents of a package version whose unit is the core or one of the named features, in
 * package order. The translation of a feature is left out: it merges into the core translation of
 * its bundle and language (featureTranslations.ts), which the fixture ships for every language.
 */
function expectedUnits(version: FixtureVersion, features: Array<string>): Array<string> {
    return shown(featurePackage(version).configurations.filter((document) => ['core', ...features].includes(unitNameOf(document))
        && !(document.type === 'translation' && unitNameOf(document) !== 'core')));
}

function select(version: FixtureVersion, run: DeliveryRun, chosen: unknown, state: IDeliveryInstance): IDeliverySelection {
    const { configurations } = featurePackage(version);
    return selectDelivery({ configurations, ownBundle: SAFETY, run, chosen, instance: state });
}

/** The state of every feature of a package version on an instance. */
function statesOf(version: FixtureVersion, state: IDeliveryInstance): Record<string, string> {
    const { configurations } = featurePackage(version);
    const states = featureStatesOf(configurations, deliveryUnitsOf(configurations, SAFETY).entries, state);
    return Object.fromEntries([...states].map(([hid, of]) => [FEATURE_NAMES[hid], of.state]));
}

describe('featureStatesOf', () => {
    it('reads installed from a live feature yml of the bundle, and markedDeleted from one marked deleted', () => {
        expect(statesOf('v1', instance({ installed: [TRACKING], deleted: [BILLING] }))).toEqual({ tracking: 'installed', billing: 'markedDeleted' });
    });

    it('reads alreadyThere from a live hid of an object the feature owns', () => {
        expect(statesOf('v1', instance({ live: [HIDS.billingMenu] }))).toEqual({ tracking: 'off', billing: 'alreadyThere' });
    });

    it('does not count a live object of the hid in another bundle for alreadyThere', () => {
        expect(statesOf('v1', instance({ elsewhereLive: [HIDS.billingMenu, HIDS.trackingForm] }))).toEqual({ tracking: 'off', billing: 'off' });
    });

    it('does not count a live hid of a dock or of a translation for alreadyThere', () => {
        // The product of masterdata is always live: tracking docks into it, so it does not count.
        // billing docks into tracking's form: a live trackingForm makes tracking alreadyThere, not billing.
        expect(statesOf('v1', instance({ live: [HIDS.trackingForm, HIDS.billingTranslation] }))).toEqual({ tracking: 'alreadyThere', billing: 'off' });
        expect(statesOf('v1', instance({ live: [HIDS.trackingTranslation] }))).toEqual({ tracking: 'off', billing: 'off' });
    });

    it('does not take a feature yml of the same hid in another bundle for an installed feature', () => {
        expect(statesOf('v1', instance({ elsewhere: [TRACKING] }))).toEqual({ tracking: 'off', billing: 'off' });
    });

    it('never adopts a feature from its live objects when its yml lies marked deleted', () => {
        expect(statesOf('v1', instance({ deleted: [BILLING], live: [HIDS.billingMenu] }))).toEqual({ tracking: 'off', billing: 'markedDeleted' });
    });

    it('shows a feature that is new in this version as off', () => {
        // A feature that is not installed is 'off', also when it is new.
        expect(statesOf('v2', instance({ installed: [TRACKING] }))).toEqual({ tracking: 'installed', billing: 'off', customs: 'off' });
    });
});

describe('selectDelivery — which units a run delivers', () => {
    it('keeps an installed feature without a choice and drops an off feature whole, keeping the order of the rest', () => {
        const selection = select('v1', 'update', undefined, instance({ installed: [TRACKING] }));
        expect(selection.problems).toEqual([]);
        expect(shown(selection.configurations)).toEqual(expectedUnits('v1', ['tracking']));
        // billing's yml, field, menu, dock into tracking's form and translation are all gone.
        expect(selection.configurations.some((document) => document._hid === BILLING || document.feature === BILLING)).toBe(false);
    });

    it('delivers one translation per language: the core one, with the strings of the core first and then those of the selected features', () => {
        const selection = select('v2', 'update', [BILLING], instance({ installed: [TRACKING] }));
        const translations = selection.configurations.filter((document) => document.type === 'translation');
        expect(translations).toHaveLength(1);
        expect(translations[0]._hid).toBe(HIDS.coreTranslation);
        expect('feature' in translations[0]).toBe(false);
        expect(Object.keys(translations[0].strings as Record<string, string>)).toEqual(['Orders', 'Tracking', 'Billing']);
    });

    it('adopts a feature whose objects are already there at an update, and keeps it with its documents', () => {
        const selection = select('v1', 'update', undefined, instance({ installed: [TRACKING], live: [HIDS.billingMenu] }));
        expect(shown(selection.configurations)).toEqual(expectedUnits('v1', ['tracking', 'billing']));
        expect(selection.features.map((feature) => `${feature.name} ${feature.state} ${feature.selected}`)).toEqual(['tracking installed true', 'billing alreadyThere true']);
    });

    it('picks the features on by default at a reviewed install without a choice, and none with an empty choice', () => {
        expect(shown(select('v1', 'install', undefined, instance()).configurations)).toEqual(expectedUnits('v1', ['tracking']));
        // A choice of null is no choice, like a missing key: the default applies.
        expect(select('v1', 'install', null, instance())).toMatchObject({ problems: [], configurations: select('v1', 'install', undefined, instance()).configurations });
        expect(shown(select('v1', 'install', [], instance()).configurations)).toEqual(expectedUnits('v1', []));
    });

    // Billing requires tracking: a choice of billing alone switches tracking on too.
    it('switches on tracking with a choice of billing, which requires it', () => {
        expect(shown(select('v1', 'install', [BILLING], instance()).configurations)).toEqual(expectedUnits('v1', ['tracking', 'billing']));
    });

    it('never defaults at an update, a reconcile or a reapply', () => {
        for (const run of ['update', 'reconcileInstall', 'reconcileUpdate', 'reapply'] as const) {
            expect({ run, delivered: shown(select('v1', run, undefined, instance()).configurations) }).toEqual({ run, delivered: expectedUnits('v1', []) });
        }
    });

    // A reconcile pulls in what an adopted feature requires from its own package: billing needs
    // tracking.
    it('adopts the features already there at a reconcile with what they require of the package, and ignores a choice there', () => {
        for (const run of ['reconcileInstall', 'reconcileUpdate'] as const) {
            const selection = select('v1', run, [TRACKING], instance({ live: [HIDS.billingMenu] }));
            expect({ run, delivered: shown(selection.configurations) }).toEqual({ run, delivered: expectedUnits('v1', ['tracking', 'billing']) });
        }
    });

    it('keeps only what is installed at a reapply: it adopts no feature already there', () => {
        const selection = select('v1', 'reapply', undefined, instance({ installed: [TRACKING], live: [HIDS.billingMenu] }));
        expect(shown(selection.configurations)).toEqual(expectedUnits('v1', ['tracking']));
    });

    it('activates the chosen features on top of the installed ones and the ones already there', () => {
        const selection = select('v2', 'activate', [CUSTOMS], instance({ installed: [TRACKING], live: [HIDS.billingMenu] }));
        expect(selection.problems).toEqual([]);
        expect(shown(selection.configurations)).toEqual(expectedUnits('v2', ['tracking', 'billing', 'customs']));
        // A feature that is not installed is 'off', also when it is new.
        expect(selection.features.map((feature) => `${feature.name} ${feature.state} ${feature.selected}`))
            .toEqual(['tracking installed true', 'billing alreadyThere true', 'customs off true']);
    });

    it('refuses an activation that switches nothing on', () => {
        expect(select('v1', 'activate', [TRACKING], instance({ installed: [TRACKING] })).problems)
            .toEqual([ACTIVATION_SWITCHES_ON_NOTHING]);
        expect(select('v1', 'activate', undefined, instance({ installed: [TRACKING] })).problems)
            .toEqual([ACTIVATION_SWITCHES_ON_NOTHING]);
        // A feature already there is on without a choice: no choice still switches nothing on.
        expect(select('v1', 'activate', undefined, instance({ installed: [TRACKING], live: [HIDS.billingMenu] })).problems)
            .toEqual([ACTIVATION_SWITCHES_ON_NOTHING]);
    });

    // A chosen feature whose objects are already there is not installed: the activation writes
    // its yml and adopts its objects, as it does when another feature is chosen with it.
    it('switches on a chosen feature whose objects are already there', () => {
        const selection = select('v1', 'activate', [BILLING], instance({ installed: [TRACKING], live: [HIDS.billingMenu] }));
        expect(selection.problems).toEqual([]);
        expect(selection.features.map((feature) => `${feature.name} ${feature.state} ${feature.selected}`))
            .toEqual(['tracking installed true', 'billing alreadyThere true']);
        expect(shown(selection.configurations)).toEqual(expectedUnits('v1', ['tracking', 'billing']));
    });

    it('never selects a feature whose yml lies marked deleted, not even on by default', () => {
        const configurations = featurePackage('v1').configurations.map((document) => document._hid === BILLING ? { ...document, enabledByDefault: true } : document);
        const selection = selectDelivery({ configurations, ownBundle: SAFETY, run: 'install', chosen: undefined, instance: instance({ deleted: [BILLING, TRACKING] }) });
        expect(shown(selection.configurations)).toEqual(expectedUnits('v1', []));
    });

    // Every entry of requires says how this instance meets it: masterdata is there, and tracking,
    // which billing requires, is installed, so this run delivers it.
    it('lists every feature of the package with its state and whether the run delivers it', () => {
        const selection = select('v2', 'update', [BILLING], instance({ installed: [TRACKING] }));
        expect(selection.features).toEqual([
            {
                hid: TRACKING, bundle: SAFETY, name: 'tracking', label: 'Tracking', enabledByDefault: true,
                requires: [{ bundle: MASTERDATA, label: 'Masterdata', state: 'installed' }], state: 'installed', selected: true,
            },
            {
                hid: BILLING, bundle: SAFETY, name: 'billing', label: 'Billing', enabledByDefault: false,
                requires: [{ bundle: SAFETY, feature: TRACKING, label: 'Tracking', state: 'delivered' }], state: 'off', selected: true,
            },
            // A feature that is not installed is 'off', also when it is new.
            { hid: CUSTOMS, bundle: SAFETY, name: 'customs', label: 'Customs', enabledByDefault: false, requires: [], state: 'off', selected: false },
        ]);
    });

    it('lists the description and the requires of a feature as the package states them', () => {
        const requires = [{ bundle: MASTERDATA }, { bundle: SAFETY, feature: TRACKING, label: 'Tracking' }];
        const configurations = featurePackage('v1').configurations.map((document) => document._hid === BILLING ? { ...document, description: 'Invoices', requires } : document);
        const selection = selectDelivery({ configurations, ownBundle: SAFETY, run: 'install', chosen: [BILLING], instance: instance() });
        expect(selection.features.find((feature) => feature.hid === BILLING)).toMatchObject({ description: 'Invoices', requires });
    });

    it('lists no feature for a package without features', () => {
        const configurations = featurePackage('v1').configurations.filter((document) => document.type !== 'feature' && !document.feature);
        expect(selectDelivery({ configurations, ownBundle: SAFETY, run: 'install', chosen: undefined, instance: instance() })).toMatchObject({ configurations, features: [], problems: [] });
    });

    it('leaves a stray copy in a package without features to the validation, which names it among the rest of its lines', () => {
        const configurations = featurePackage('v1').configurations.filter((document) => document.type !== 'feature' && !document.feature);
        const stray = configurations.find((document) => document._hid === HIDS.ordersMenu);
        if (!stray) {
            throw new Error('v1 has no core menu orders');
        }
        const selection = selectDelivery({ configurations: [...configurations, { ...stray }], ownBundle: SAFETY, run: 'install', chosen: undefined, instance: instance() });
        expect(selection.problems).toEqual([]);
    });

    it('answers the cores that declare requires, with each entry resolved', () => {
        const configurations = withRequires(featurePackage('v1').configurations, SAFETY, [{ bundle: MASTERDATA, label: 'Masterdata' }]);

        const selection = selectDelivery({ configurations, ownBundle: SAFETY, run: 'install', chosen: [], instance: instance() });

        expect(selection.problems).toEqual([]);
        expect(selection.requirements).toEqual([{ bundle: SAFETY, requires: [{ bundle: MASTERDATA, label: 'Masterdata', state: 'installed' }] }]);
        expect(select('v1', 'install', [], instance()).requirements).toEqual([]);
    });

    // Tracking is on by default, and it needs masterdata, which this instance does not have: without
    // a choice it stays off with the refused entry, and the run goes on. Chosen, it refuses the run.
    it('withholds a feature on by default whose requirement cannot be met, and refuses it when it is chosen', () => {
        const bare: IDeliveryInstance = { ...instance(), live: new Set(), documents: [] };
        const line = `feature "tracking" needs "Masterdata" (${MASTERDATA}), which this instance does not have — install "Masterdata" first`;

        const withheld = select('v1', 'install', undefined, bare);
        const chosen = select('v1', 'install', [TRACKING], bare);

        expect(withheld.problems).toEqual([]);
        expect([...withheld.withheld]).toEqual([TRACKING]);
        expect(shown(withheld.configurations)).toEqual(expectedUnits('v1', []));
        expect(withheld.features.find((feature) => feature.hid === TRACKING)).toMatchObject({
            state: 'off', selected: false, requires: [{ bundle: MASTERDATA, label: 'Masterdata', state: 'refused', problem: line }],
        });
        expect(chosen.problems).toEqual([line]);
        expect([...chosen.withheld]).toEqual([]);
    });

    // A feature of another installed app is that app's to switch on: the selection hands the need
    // to the plan, which asks the other app.
    it('hands a need on a feature of another installed app to the plan, and shows the entry as otherApp', () => {
        const safetyThere: IDeliveryInstance = {
            ...instance(),
            live: new Set([liveKey(SAFETY, undefined)]),
            appsOfBundle: (bundle) => (bundle === SAFETY ? [SAFETY_APP] : []),
        };

        const selection = selectDelivery({ configurations: dependentPackage('a1').configurations, ownBundle: DEPOT, run: 'install', chosen: [INVOICING], instance: safetyThere });

        expect(selection.problems).toEqual([]);
        expect(selection.foreignNeeds).toEqual([{ bundle: SAFETY, feature: BILLING, label: 'Billing', requiredBy: [INVOICING] }]);
        expect(selection.features.find((feature) => feature.hid === INVOICING)?.requires).toEqual([
            { bundle: SAFETY, feature: BILLING, label: 'Billing', state: 'otherApp' },
            { bundle: DEPOT, feature: LEDGER, label: 'Ledger', state: 'activatesAlso' },
        ]);
        expect(select('v1', 'install', [BILLING], instance()).foreignNeeds).toEqual([]);
    });

    it('reports the structural problems of the whole package, also of a unit that is off', () => {
        // A core dock into tracking's form breaks the strict reference rule, while tracking is off
        // (an empty choice).
        const configurations = [
            ...featurePackage('v1').configurations,
            { _hid: HIDS.trackingForm, type: 'form', bundle: SAFETY, name: 'trackingForm', layouts: [{ layout: SIDEBAR_LAYOUT, slots: [{ slotId: 'bottom', element: { field: { fieldReference: HIDS.note } } }] }] },
        ];
        const selection = selectDelivery({ configurations, ownBundle: SAFETY, run: 'install', chosen: [], instance: instance() });
        expect(selection.problems).toEqual([expect.stringMatching(/the core never builds on a feature of its bundle/)]);
    });
});

describe('the lines of the strict reference check by run', () => {
    /** Tracking docks into the product of masterdata, but its yml does not require masterdata. */
    const LINE = `entity "product" of feature "tracking" docks into the core of "masterdata" (${HIDS.product}), which feature "tracking" does not require — `
        + `add {bundle: ${MASTERDATA}} to its requires`;

    /** A selection of v1 whose tracking requires nothing, on an instance where tracking is installed. */
    function withoutTrackingRequires(run: DeliveryRun, chosen: unknown): IDeliverySelection {
        const configurations = withRequires(featurePackage('v1').configurations, TRACKING, []);
        return selectDelivery({ configurations, ownBundle: SAFETY, run, chosen, instance: instance({ installed: [TRACKING] }) });
    }

    // The strict reference lines only warn at a reapply and a reconcile.
    it('refuses an install, an update and an activation, and lets a reapply and a reconcile go on', () => {
        expect(Object.fromEntries(RUNS.map((run) => [run, strictLinesRefuse(run)]))).toEqual({
            install: true, reconcileInstall: false, update: true, reconcileUpdate: false, reapply: false, activate: true,
        });
    });

    // The strict reference lines only warn at a reapply and a reconcile.
    it('keeps the strict lines as a list of their own at every run, and adds them to the problems where they refuse', () => {
        for (const run of RUNS) {
            const selection = withoutTrackingRequires(run, run === 'activate' ? [BILLING] : undefined);
            expect({ run, strict: selection.strict, problems: selection.problems }).toEqual({ run, strict: [LINE], problems: strictLinesRefuse(run) ? [LINE] : [] });
        }
    });

    it('keeps no line for a package whose units require what they point at', () => {
        for (const run of RUNS) {
            const selection = select('v1', run, run === 'activate' ? [BILLING] : undefined, instance({ installed: [TRACKING] }));
            expect({ run, strict: selection.strict, problems: selection.problems }).toEqual({ run, strict: [], problems: [] });
        }
    });
});

describe('checkFeatureChoice', () => {
    const states = () => {
        const { configurations } = featurePackage('v1');
        return featureStatesOf(configurations, deliveryUnitsOf(configurations, SAFETY).entries, instance({ installed: [TRACKING] }));
    };

    it('takes no key as no choice, and folds a hid chosen twice', () => {
        expect(checkFeatureChoice(undefined, states())).toEqual({ chosen: undefined, problems: [] });
        // null is no choice either: not refused, and not an empty choice.
        expect(checkFeatureChoice(null, states())).toEqual({ chosen: undefined, problems: [] });
        expect(checkFeatureChoice([BILLING, BILLING], states())).toEqual({ chosen: [BILLING], problems: [] });
    });

    it('takes an installed feature as a no-op', () => {
        expect(checkFeatureChoice([TRACKING], states())).toEqual({ chosen: [TRACKING], problems: [] });
    });

    it('refuses what is no list of feature hids of this package', () => {
        expect(checkFeatureChoice('tracking', states()).problems).toEqual([expect.stringMatching(/^features is not a list of feature hids/)]);
        expect(checkFeatureChoice({ [TRACKING]: true }, states()).problems).toEqual([expect.stringMatching(/^features is not a list of feature hids/)]);
        expect(checkFeatureChoice([{ hid: TRACKING }, 'tracking', HIDS.ordersMenu, CUSTOMS], states()).problems).toEqual([
            expect.stringMatching(/^features\[0\] is not the hid of a feature/),
            expect.stringMatching(/^features\[1\] "tracking" is not the hid of a feature/),
            expect.stringMatching(/^features\[2\] "Menu\.\w+" is not the hid of a feature/),
            expect.stringMatching(/^This app delivers no feature "Feature\.\w+"/),
        ]);
    });

    it('refuses a feature whose yml lies marked deleted, naming its path', () => {
        const { configurations } = featurePackage('v1');
        const deleted = featureStatesOf(configurations, deliveryUnitsOf(configurations, SAFETY).entries, instance({ deleted: [BILLING] }));
        expect(checkFeatureChoice([BILLING], deleted).problems)
            .toEqual(['feature "billing" lies marked deleted in safety/features/billing/billing.feature.yml — remove the file or the flag first']);
    });

    it('refuses a choice at the selection before anything is selected for it', () => {
        const selection = select('v1', 'install', [CUSTOMS], instance());
        expect(selection.problems).toEqual([expect.stringMatching(/^This app delivers no feature/)]);
        expect(shown(selection.configurations)).toEqual(expectedUnits('v1', []));
    });
});

describe('migrationsOfUnits and the features whose migrations run', () => {
    /** The labels of the migrations of v2 that a run with these features runs. */
    const labels = (migrations: ReadonlyArray<IAppMigration>): Array<string> => migrations.map((migration) => migration.label ?? '');

    it('keeps the core and the features in the set, in their order', () => {
        const { migrations } = featurePackage('v2');
        expect(labels(migrationsOfUnits(migrations, new Set([TRACKING])))).toEqual(['core 1.1.0', 'tracking 1.1.0', 'core 1.2.0', 'tracking 1.2.0']);
        expect(labels(migrationsOfUnits(migrations, new Set()))).toEqual(['core 1.1.0', 'core 1.2.0']);
    });

    it('runs the migrations of the features installed at the start of the run, not of a feature chosen now', () => {
        const selection = select('v2', 'update', [CUSTOMS], instance({ installed: [TRACKING] }));
        expect([...selection.runFeatures]).toEqual([TRACKING]);
        expect(labels(migrationsOfUnits(featurePackage('v2').migrations, selection.runFeatures))).toEqual(['core 1.1.0', 'tracking 1.1.0', 'core 1.2.0', 'tracking 1.2.0']);
    });

    it('runs the migrations of a feature adopted because its objects are already there', () => {
        // An adopted feature runs the migrations of the update.
        expect(ALREADY_THERE_FEATURES_RUN_MIGRATIONS).toBe(true);
        const selection = select('v2', 'update', undefined, instance({ installed: [TRACKING], live: [HIDS.billingMenu] }));
        expect([...selection.runFeatures].sort()).toEqual([TRACKING, BILLING].sort());
        expect(labels(migrationsOfUnits(featurePackage('v2').migrations, selection.runFeatures))).toEqual(['core 1.1.0', 'tracking 1.1.0', 'billing 1.1.0', 'core 1.2.0', 'tracking 1.2.0', 'billing 1.2.0']);
    });

    // An adopted feature that stays off, because what it needs cannot be met, still owns
    // live objects in their old shape. Nothing replays the range later, so its migrations run, and a
    // target they cannot find is skipped.
    it('runs the migrations of an adopted feature that stays off at an update and a reconcile of one', () => {
        const configurations = withRequires(featurePackage('v2').configurations, BILLING, [
            { bundle: SAFETY, feature: TRACKING, label: 'Tracking' },
            { bundle: WAREHOUSE, label: 'Warehouse' },
        ]);
        const state = instance({ installed: [TRACKING], live: [HIDS.trackingCode, HIDS.trackingMenu, HIDS.trackingForm, HIDS.billingMenu, HIDS.invoiceNo] });
        for (const run of ['update', 'reconcileUpdate'] as const) {
            const selection = selectDelivery({ configurations, ownBundle: SAFETY, run, instance: state });
            expect([run, selection.problems, [...selection.withheld]]).toEqual([run, [], [BILLING]]);
            expect([...selection.runFeatures].sort()).toEqual([TRACKING, BILLING].sort());
            expect([...selection.incompleteFeatures]).toEqual([BILLING]);
        }
    });

    it('runs no migration of a feature already there at a reapply, where it is not delivered', () => {
        const selection = select('v2', 'reapply', undefined, instance({ installed: [TRACKING], live: [HIDS.billingMenu] }));
        expect([...selection.runFeatures]).toEqual([TRACKING]);
    });

    // A feature marked deleted is never delivered, but objects of it that lie live still need the
    // migrations of the range: once the flag goes, nothing replays them.
    it('runs the migrations of a feature marked deleted that still owns a live object, and does not deliver it', () => {
        const selection = select('v2', 'update', undefined, instance({ installed: [TRACKING], deleted: [BILLING], live: [HIDS.billingMenu] }));
        expect([...selection.runFeatures].sort()).toEqual([TRACKING, BILLING].sort());
        expect(selection.features.map((feature) => `${feature.name} ${feature.state} ${feature.selected}`))
            .toEqual(['tracking installed true', 'billing markedDeleted false', 'customs off false']);
        expect(shown(selection.configurations)).toEqual(expectedUnits('v2', ['tracking']));
    });

    it('runs no migration of a feature marked deleted without live objects', () => {
        const selection = select('v2', 'update', undefined, instance({ installed: [TRACKING], deleted: [BILLING] }));
        expect([...selection.runFeatures]).toEqual([TRACKING]);
    });
});

describe('the features whose objects did not all arrive', () => {
    /** Every whole object of tracking: its docks and its translation are no objects of it. */
    const TRACKING_OBJECTS = [HIDS.trackingCode, HIDS.trackingMenu, HIDS.trackingForm];

    it('names an installed feature none of whose objects is live: a run that stopped after its yml', () => {
        const selection = select('v2', 'update', undefined, instance({ installed: [TRACKING, BILLING], live: TRACKING_OBJECTS }));
        expect([...selection.runFeatures].sort()).toEqual([TRACKING, BILLING].sort());
        expect([...selection.incompleteFeatures]).toEqual([BILLING]);
    });

    it('names a feature adopted through some of its objects only', () => {
        const selection = select('v2', 'update', undefined, instance({ installed: [TRACKING], live: [...TRACKING_OBJECTS, HIDS.billingMenu] }));
        expect([...selection.incompleteFeatures]).toEqual([BILLING]);
    });

    it('names no feature whose objects are all live', () => {
        const selection = select('v2', 'update', undefined, instance({ installed: [TRACKING], live: [...TRACKING_OBJECTS, HIDS.billingMenu, HIDS.invoiceNo] }));
        expect([...selection.runFeatures].sort()).toEqual([TRACKING, BILLING].sort());
        expect([...selection.incompleteFeatures]).toEqual([]);
    });

    it('names only features whose migrations run', () => {
        const selection = select('v2', 'update', [CUSTOMS], instance({ installed: [TRACKING], live: TRACKING_OBJECTS }));
        expect([...selection.incompleteFeatures]).toEqual([]);
    });
});
