import * as yaml from 'js-yaml';
import type { IRequirement } from 'herp-types';
import { CUSTOMS_DESK, DEPOT, INVOICING, LEDGER, WAREHOUSE, dependentPackage } from '../../../test/delivery/dependentPackage.js';
import {
    BILLING, CUSTOMS, MASTERDATA, SAFETY, SHIPPING_BUNDLE, TRACKING, featurePackage, masterdataSeed, stripFeatures, withRequires, withoutRequires,
} from '../../../test/delivery/featurePackage.js';
import { UnitNames, type DeliveredDocument } from './deliveryUnits.js';
import { allowedUnitsOf, requirementGraphProblems, requirementSourceOf, requirementsOf } from './requirementGraph.js';

/**
 * @file Specs of the graph of `requires` (requirementGraph.ts). A unit is the core of a bundle or one
 * feature of it. What a unit declares is read from the package of the run first, then from the
 * packages of other apps the run switches on, then from the tree. A unit may point at what it
 * requires, transitively (allowedUnitsOf): a feature always reaches the core of its bundle, and a
 * reached feature brings its core along. Requiring a bundle reaches its core only. The core never
 * reaches a feature of its own bundle. The problems of the graph are found on the whole package:
 * a feature named under the wrong bundle and a circle through an own unit refuse every run, and
 * the core requiring a feature of its own bundle is a line of the strict rule.
 * A circle is found whatever unit the search enters it at, also one that closes only through the
 * edge from a feature to the core of its bundle.
 * The packages are the feature package of the safety app and the dependent package of depot.
 */

/** A unit as allowedUnitsOf keys it. */
function key(bundle: string, feature?: string): string {
    return `${bundle}|${feature ?? ''}`;
}

/** The masterdata seed as the tree holds it. */
function masterdataTree(): Array<DeliveredDocument> {
    return Object.values(masterdataSeed()).map((content) => yaml.load(content) as DeliveredDocument);
}

/** The tree after an install of safety v1 with tracking and billing, next to masterdata. */
function safetyTree(configurations: ReadonlyArray<DeliveredDocument> = featurePackage('v1').configurations): Array<DeliveredDocument> {
    return [...configurations, ...masterdataTree()];
}

/** A bundle yml of the tree. */
function bundleYml(hid: string, name: string, requires?: ReadonlyArray<IRequirement>): DeliveredDocument {
    return { _hid: hid, type: 'bundle', name, label: name, ...requires === undefined ? {} : { requires: [...requires] } };
}

/** The problems of the graph of a depot package on a tree. */
function depotProblems(whole: ReadonlyArray<DeliveredDocument>, tree: ReadonlyArray<DeliveredDocument> = safetyTree()): ReturnType<typeof requirementGraphProblems> {
    return requirementGraphProblems({ whole, ownBundle: DEPOT, names: new UnitNames(whole, tree), source: requirementSourceOf({ packages: [whole], documents: tree }) });
}

const CIRCLE = 'units may not need each other in a circle';

describe('requirementsOf', () => {
    it('reads the entries of a yml with their bundle, feature and label', () => {
        const billing = featurePackage('v1').configurations.find((document) => document._hid === BILLING);

        expect(requirementsOf(billing ?? {})).toEqual([{ bundle: SAFETY, feature: TRACKING, label: 'Tracking' }]);
    });

    it('answers no entry for a yml without a list, and leaves out what is no entry', () => {
        expect(requirementsOf({ _hid: SAFETY, type: 'bundle' })).toEqual([]);
        expect(requirementsOf({ _hid: SAFETY, type: 'bundle', requires: null })).toEqual([]);
        expect(requirementsOf({ _hid: SAFETY, type: 'bundle', requires: ['x', { bundle: MASTERDATA }] })).toEqual([{ bundle: MASTERDATA }]);
    });
});

describe('requirementSourceOf', () => {
    it('reads an own unit from the package, not from an older yml of the tree', () => {
        const older = withRequires(featurePackage('v1').configurations, TRACKING, [{ bundle: WAREHOUSE, label: 'Warehouse' }]);
        const source = requirementSourceOf({ packages: [featurePackage('v1').configurations], documents: older });

        expect(source.requiresOf({ bundle: SAFETY, feature: TRACKING })).toEqual([{ bundle: MASTERDATA, label: 'Masterdata' }]);
    });

    it('reads the package of a co-activated app before the tree, and the tree for every other unit', () => {
        const coActivated = featurePackage('v1', { trackingNeedsCustoms: true }).configurations;
        const tree = [...safetyTree(), bundleYml(MASTERDATA, 'masterdata', [{ bundle: WAREHOUSE }])].filter((document) => !(document._hid === MASTERDATA && document.requires === undefined));
        const source = requirementSourceOf({ packages: [dependentPackage('a1').configurations, coActivated], documents: tree });

        expect(source.requiresOf({ bundle: SAFETY, feature: TRACKING })).toEqual([{ bundle: MASTERDATA, label: 'Masterdata' }, { bundle: SAFETY, feature: CUSTOMS, label: 'Customs' }]);
        expect(source.requiresOf({ bundle: MASTERDATA })).toEqual([{ bundle: WAREHOUSE }]);
        expect(source.requiresOf({ bundle: DEPOT, feature: INVOICING })).toEqual([{ bundle: SAFETY, feature: BILLING, label: 'Billing' }, { bundle: DEPOT, feature: LEDGER, label: 'Ledger' }]);
    });

    it('knows nothing of a unit no layer holds a yml of, and a yml marked deleted holds nothing', () => {
        const deleted = featurePackage('v1').configurations.map((document) => (document._hid === BILLING ? { ...document, deleted: true } : document));
        const source = requirementSourceOf({ packages: [], documents: deleted });

        expect(source.requiresOf({ bundle: WAREHOUSE })).toBeUndefined();
        expect(source.requiresOf({ bundle: SAFETY, feature: BILLING })).toBeUndefined();
        expect(source.requiresOf({ bundle: SAFETY })).toEqual([]);
    });

    it('takes the yml of a feature in the bundle the unit names only', () => {
        const source = requirementSourceOf({ packages: [featurePackage('v1').configurations], documents: [] });

        expect(source.requiresOf({ bundle: MASTERDATA, feature: TRACKING })).toBeUndefined();
        expect(source.bundleOfFeature(TRACKING)).toBe(SAFETY);
        expect(source.bundleOfFeature(LEDGER)).toBeUndefined();
    });
});

describe('allowedUnitsOf', () => {
    const v1Source = (): ReturnType<typeof requirementSourceOf> => requirementSourceOf({ packages: [featurePackage('v1').configurations], documents: masterdataTree() });

    it('lets a feature reach the core of its bundle without requires', () => {
        const plain = withoutRequires(featurePackage('v1').configurations);

        expect(allowedUnitsOf({ bundle: SAFETY, feature: TRACKING }, requirementSourceOf({ packages: [plain], documents: [] })))
            .toEqual(new Set([key(SAFETY, TRACKING), key(SAFETY)]));
    });

    it('never lets the core reach a feature of its own bundle', () => {
        expect(allowedUnitsOf({ bundle: SAFETY }, v1Source())).toEqual(new Set([key(SAFETY)]));
    });

    it('reaches the core of a required bundle and none of its features', () => {
        const allowed = allowedUnitsOf({ bundle: SAFETY, feature: TRACKING }, v1Source());

        expect(allowed).toEqual(new Set([key(SAFETY, TRACKING), key(SAFETY), key(MASTERDATA)]));
    });

    it('reaches a required feature with the core of its bundle, and what that feature requires', () => {
        expect(allowedUnitsOf({ bundle: SAFETY, feature: BILLING }, v1Source()))
            .toEqual(new Set([key(SAFETY, BILLING), key(SAFETY), key(SAFETY, TRACKING), key(MASTERDATA)]));
    });

    it('follows what the tree declares, transitively, through features and cores of other bundles', () => {
        const tree = [...safetyTree().filter((document) => document._hid !== MASTERDATA), bundleYml(MASTERDATA, 'masterdata', [{ bundle: WAREHOUSE }])];
        const source = requirementSourceOf({ packages: [dependentPackage('a1').configurations], documents: tree });

        expect(allowedUnitsOf({ bundle: DEPOT, feature: INVOICING }, source)).toEqual(new Set([
            key(DEPOT, INVOICING), key(DEPOT), key(SAFETY, BILLING), key(SAFETY), key(DEPOT, LEDGER), key(SAFETY, TRACKING), key(MASTERDATA), key(WAREHOUSE),
        ]));
    });

    it('lets a feature inherit what the core of its bundle requires', () => {
        const source = requirementSourceOf({ packages: [dependentPackage('a1').configurations], documents: safetyTree() });

        expect(allowedUnitsOf({ bundle: DEPOT, feature: LEDGER }, source)).toEqual(new Set([key(DEPOT, LEDGER), key(DEPOT), key(SAFETY)]));
    });

    it('ends in a circle of requires and reaches every unit of it', () => {
        const source = requirementSourceOf({ packages: [dependentPackage('a1', 'withCycle').configurations], documents: safetyTree() });

        expect(allowedUnitsOf({ bundle: DEPOT, feature: LEDGER }, source)).toEqual(new Set([
            key(DEPOT, LEDGER), key(DEPOT), key(DEPOT, INVOICING), key(SAFETY), key(SAFETY, BILLING), key(SAFETY, TRACKING), key(MASTERDATA),
        ]));
    });

    it('does not let the core reach its own feature by requiring it', () => {
        const whole = withRequires(dependentPackage('a1').configurations, DEPOT, [{ bundle: SAFETY }, { bundle: DEPOT, feature: LEDGER }]);

        expect(allowedUnitsOf({ bundle: DEPOT }, requirementSourceOf({ packages: [whole], documents: safetyTree() }))).toEqual(new Set([key(DEPOT), key(SAFETY)]));
    });

    it('reaches a feature named under the wrong bundle in the bundle its yml names', () => {
        const whole = withRequires(dependentPackage('a1').configurations, INVOICING, [{ bundle: SAFETY, feature: LEDGER, label: 'Ledger' }]);

        expect(allowedUnitsOf({ bundle: DEPOT, feature: INVOICING }, requirementSourceOf({ packages: [whole], documents: safetyTree() })))
            .toEqual(new Set([key(DEPOT, INVOICING), key(DEPOT), key(DEPOT, LEDGER), key(SAFETY)]));
    });
});

describe('requirementGraphProblems', () => {
    it('finds nothing in the versions of the feature package, with requires and without', () => {
        for (const version of ['v1', 'v2', 'v3'] as const) {
            for (const whole of [featurePackage(version).configurations, withoutRequires(featurePackage(version).configurations), stripFeatures(featurePackage(version).configurations)]) {
                const problems = requirementGraphProblems({
                    whole, ownBundle: SAFETY, names: new UnitNames(whole, masterdataTree()), source: requirementSourceOf({ packages: [whole], documents: masterdataTree() }),
                });
                expect({ version, problems }).toEqual({ version, problems: { problems: [], strict: [] } });
            }
        }
    });

    it('finds nothing in the dependent package, whose features need the core of their bundle', () => {
        expect(depotProblems(dependentPackage('a1').configurations)).toEqual({ problems: [], strict: [] });
        expect(depotProblems(withRequires(dependentPackage('a1').configurations, LEDGER, [{ bundle: DEPOT, label: 'Depot' }]))).toEqual({ problems: [], strict: [] });
    });

    it('names a circle of two features once, from the first of them in the package', () => {
        expect(depotProblems(dependentPackage('a1', 'withCycle').configurations)).toEqual({
            problems: [`feature "invoicing" needs itself: feature "invoicing" → feature "ledger" → feature "invoicing" — ${CIRCLE}`],
            strict: [],
        });
    });

    it('names a circle of three features once, with its path', () => {
        const toCustomsDesk = withRequires(dependentPackage('a1').configurations, LEDGER, [{ bundle: DEPOT, feature: CUSTOMS_DESK }]);
        const whole = withRequires(toCustomsDesk, CUSTOMS_DESK, [{ bundle: SAFETY, feature: CUSTOMS }, { bundle: DEPOT, feature: INVOICING }]);

        expect(depotProblems(whole).problems).toEqual([
            `feature "invoicing" needs itself: feature "invoicing" → feature "ledger" → feature "customsDesk" → feature "invoicing" — ${CIRCLE}`,
        ]);
    });

    it('names a circle from its first unit in package order, also when the search enters it at another unit', () => {
        // invoicing comes first and leads into the circle at customsDesk; ledger comes before customsDesk.
        const intoCircle = withRequires(dependentPackage('a1').configurations, INVOICING, [{ bundle: DEPOT, feature: CUSTOMS_DESK }]);
        const ledgerNeeds = withRequires(intoCircle, LEDGER, [{ bundle: DEPOT, feature: CUSTOMS_DESK }]);
        const whole = withRequires(ledgerNeeds, CUSTOMS_DESK, [{ bundle: DEPOT, feature: LEDGER }]);

        expect(depotProblems(whole).problems).toEqual([
            `feature "ledger" needs itself: feature "ledger" → feature "customsDesk" → feature "ledger" — ${CIRCLE}`,
        ]);
    });

    it('names two circles of one package once each, one of them through a feature of another app in the tree', () => {
        const safetyV2 = withRequires(featurePackage('v2').configurations, CUSTOMS, [{ bundle: DEPOT, feature: CUSTOMS_DESK }]);

        expect(depotProblems(dependentPackage('a1', 'withCycle').configurations, safetyTree(safetyV2)).problems).toEqual([
            `feature "invoicing" needs itself: feature "invoicing" → feature "ledger" → feature "invoicing" — ${CIRCLE}`,
            `feature "customsDesk" needs itself: feature "customsDesk" → feature "customs" → feature "customsDesk" — ${CIRCLE}`,
        ]);
    });

    it('names a circle across two apps from the own core', () => {
        const whole = featurePackage('v1', { safetyNeedsDepot: true }).configurations;
        const tree = [...masterdataTree(), bundleYml(DEPOT, 'depot', [{ bundle: SAFETY, label: 'Safety net' }])];

        const problems = requirementGraphProblems({ whole, ownBundle: SAFETY, names: new UnitNames(whole, tree), source: requirementSourceOf({ packages: [whole], documents: tree }) });

        expect(problems).toEqual({ problems: [`the core of "safety" needs itself: the core of "safety" → the core of "depot" → the core of "safety" — ${CIRCLE}`], strict: [] });
    });

    it('names a circle that closes only through the edge from a feature to the core of its bundle', () => {
        // The core of depot requires billing, billing in the tree requires ledger of depot, and
        // ledger needs the core of depot without writing it.
        const whole = withRequires(dependentPackage('a1').configurations, DEPOT, [{ bundle: SAFETY, feature: BILLING, label: 'Billing' }]);
        const tree = safetyTree(withRequires(featurePackage('v1').configurations, BILLING, [{ bundle: DEPOT, feature: LEDGER, label: 'Ledger' }]));

        expect(depotProblems(whole, tree)).toEqual({
            problems: [`the core of "depot" needs itself: the core of "depot" → feature "billing" → feature "ledger" → the core of "depot" — ${CIRCLE}`],
            strict: [],
        });
    });

    it('names a circle through an own feature that the search reaches after a circle of the tree', () => {
        // invoicing leads into the tree at masterdata. Masterdata, warehouse and shipping need each
        // other in a circle of the tree. Masterdata also needs ledger, and ledger needs shipping.
        const toMasterdata = withRequires(dependentPackage('a1').configurations, INVOICING, [{ bundle: MASTERDATA }]);
        const whole = withRequires(toMasterdata, LEDGER, [{ bundle: SHIPPING_BUNDLE }]);
        const tree = [
            ...safetyTree().filter((document) => document._hid !== MASTERDATA),
            bundleYml(MASTERDATA, 'masterdata', [{ bundle: WAREHOUSE }, { bundle: DEPOT, feature: LEDGER }]),
            bundleYml(WAREHOUSE, 'warehouse', [{ bundle: SHIPPING_BUNDLE }]),
            bundleYml(SHIPPING_BUNDLE, 'shipping', [{ bundle: MASTERDATA }]),
        ];

        expect(depotProblems(whole, tree)).toEqual({
            problems: [`feature "ledger" needs itself: feature "ledger" → the core of "shipping" → the core of "masterdata" → feature "ledger" — ${CIRCLE}`],
            strict: [],
        });
    });

    it('leaves a circle that runs through the tree only to the apps it belongs to', () => {
        const tree = [...safetyTree().filter((document) => document._hid !== SAFETY && document._hid !== MASTERDATA),
            bundleYml(SAFETY, 'safety', [{ bundle: MASTERDATA }]), bundleYml(MASTERDATA, 'masterdata', [{ bundle: SAFETY }])];

        expect(depotProblems(dependentPackage('a1').configurations, tree)).toEqual({ problems: [], strict: [] });
    });

    it('names the core requiring a feature of its own bundle as a line of the strict rule, with no circle and nothing else', () => {
        const whole = withRequires(dependentPackage('a1').configurations, DEPOT, [{ bundle: SAFETY, label: 'Safety net' }, { bundle: DEPOT, feature: LEDGER, label: 'Ledger' }]);
        const toCore = withRequires(whole, LEDGER, [{ bundle: DEPOT }]);

        for (const shipped of [whole, toCore]) {
            expect(depotProblems(shipped)).toEqual({
                problems: [],
                strict: ['the core of "depot" requires feature "Ledger" of its own bundle — the core never builds on a feature of its bundle; move what the core needs into the core'],
            });
        }
    });

    it('names a feature of the package that a requirement names under another bundle', () => {
        const whole = withRequires(dependentPackage('a1').configurations, INVOICING, [{ bundle: SAFETY, feature: BILLING, label: 'Billing' }, { bundle: SAFETY, feature: LEDGER, label: 'Ledger' }]);

        expect(depotProblems(whole)).toEqual({
            problems: ['feature "invoicing" requires feature "Ledger" under bundle "safety", but it belongs to "depot" — name the bundle the feature belongs to'],
            strict: [],
        });
    });

    it('names a requirement by its label, else by the name of the unit, else by its hid', () => {
        const unnamed = withRequires(dependentPackage('a1').configurations, INVOICING, [{ bundle: SAFETY, feature: LEDGER }]);
        const whole = withRequires(unnamed, DEPOT, [{ bundle: DEPOT, feature: CUSTOMS_DESK }]);

        expect(depotProblems(whole)).toEqual({
            problems: ['feature "invoicing" requires feature "ledger" under bundle "safety", but it belongs to "depot" — name the bundle the feature belongs to'],
            strict: ['the core of "depot" requires feature "customsDesk" of its own bundle — the core never builds on a feature of its bundle; move what the core needs into the core'],
        });
    });
});
