import * as yaml from 'js-yaml';
import { hidHex, hidPattern, isHid } from 'herp-types';
import { parseConfigurations, parseMigrations } from 'herp-types/app';
import { isFixtureHex } from '../../../../test/configTree/configTree.js';
import { useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import {
    CUSTOMS_DESK, DEPENDENT_VARIANTS, DEPOT, DEPOT_APP_HID, DEPOT_FEATURE_NAMES, DEPOT_HIDS, INVOICING, LEDGER, MASTERDATA_FEATURE, MASTERDATA_FEATURE_FIELD,
    SHARER_APP_HID, WAREHOUSE, YARD_APP_HID, dependentPackage, masterdataFeatureSeed, yardPackage, type DependentVersion,
} from '../../../../test/delivery/dependentPackage.js';
import {
    BILLING, CUSTOMS, FEATURE_APP, FEATURE_NAMES, HIDS, MASTERDATA, SAFETY, SIDEBAR_LAYOUT, TRACKING, featurePackage, masterdataSeed, shippingPackage,
    stripFeatures, withRequires, withoutOwnDocks, withoutRequires, type FixtureVersion,
} from '../../../../test/delivery/featurePackage.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import { UnitNames } from '../../features/deliveryUnits.js';
import { allowedUnitsOf, requirementGraphProblems, requirementSourceOf } from '../../features/requirementGraph.js';
import { strictReferenceProblems } from '../../features/strictReferences.js';
import { unitIndexOf } from '../../features/unitIndex.js';
import type { ServiceConfiguration } from './appConfigurationGroups.js';

/**
 * @file The versioned feature package of the delivery specs (test/delivery/featurePackage.ts), held to
 * what the specs built on it rely on. Every hid in it is a fixture hid made with `herp-cli hid`, the
 * one system layout aside. Every document names its unit in `feature` as the unit model says,
 * docks and translations included. Each feature yml declares what it needs in `requires`, and the
 * helpers withRequires and withoutRequires change that. The folders of the image parse to the same
 * package. And every version validates on the masterdata seed (validation per unit). Every unit
 * requires what it reaches: neither the graph of `requires` nor the strict reference check finds a
 * line, and without `requires` the strict check names the docks into units a feature does not require.
 *
 * The dependent package (test/delivery/dependentPackage.ts) is held the same way: fixture hids
 * only, the unit of every document in its key `feature`, its requires as stated, its variants, and
 * the folders of its image. Both versions validate on a tree that holds safety v1 with billing (a1
 * with invoicing and ledger, a2 with ledger, whose dock places only what depot delivers), and every
 * version requires what it reaches. The yard package of that file holds fixture hids only, too.
 */

/** What tracking needs: the core of masterdata, whose product it docks into. */
const NEEDS_MASTERDATA = [{ bundle: MASTERDATA, label: 'Masterdata' }];

/** What billing needs: tracking, whose form it docks into. */
const NEEDS_TRACKING = [{ bundle: SAFETY, feature: TRACKING, label: 'Tracking' }];

/** The `requires` of the bundle or feature yml of a unit, as the package states it. */
function requiresOf(configurations: ReadonlyArray<ServiceConfiguration>, unit: string): unknown {
    return configurations.find((configuration) => configuration._hid === unit && (configuration.type === 'bundle' || configuration.type === 'feature'))?.requires;
}

/** Every document without its key `requires`. */
function withoutRequiresKey(configurations: ReadonlyArray<ServiceConfiguration>): Array<Record<string, unknown>> {
    return configurations.map(({ requires: _requires, ...rest }) => rest);
}

const VERSIONS: ReadonlyArray<FixtureVersion> = ['v1', 'v2', 'v3'];

const DEPENDENT_VERSIONS: ReadonlyArray<DependentVersion> = ['a1', 'a2'];

/** The type prefix of the hid of a document. */
function prefixOf(configuration: ServiceConfiguration): string {
    if (configuration.type === 'field') {
        return `Field__${String(configuration.fieldType)}`;
    }
    const type = String(configuration.type);
    return type.charAt(0).toUpperCase() + type.slice(1);
}

/** Every hid-shaped value and `_hid` key of a document, at any depth. */
function hidsIn(value: unknown, into: Set<string> = new Set()): Set<string> {
    if (typeof value === 'string') {
        if (isHid(value)) {
            into.add(value);
        }
    } else if (Array.isArray(value)) {
        value.forEach((entry) => hidsIn(entry, into));
    } else if (value && typeof value === 'object') {
        Object.values(value).forEach((entry) => hidsIn(entry, into));
    }
    return into;
}

/** A document by a name a failure can be read by. */
function titleOf(configuration: ServiceConfiguration): string {
    return `${String(configuration.type)} ${String(configuration.name ?? configuration.language)}${configuration.bundle !== undefined && configuration.bundle !== SAFETY ? ' (foreign)' : ''}`;
}

/** The unit every document of a package names: the feature's name, or 'core'. */
function unitsOf(configurations: ReadonlyArray<ServiceConfiguration>): Array<string> {
    return configurations.map((configuration) => {
        const feature = configuration.feature === undefined ? 'core' : FEATURE_NAMES[String(configuration.feature)] ?? String(configuration.feature);
        return `${titleOf(configuration)}: ${feature}`;
    });
}

/** A document of the dependent package by a name a failure can be read by, with its unit. */
function dependentUnitsOf(configurations: ReadonlyArray<ServiceConfiguration>): Array<string> {
    return configurations.map((configuration) => {
        const unit = configuration.feature === undefined ? 'core' : DEPOT_FEATURE_NAMES[String(configuration.feature)] ?? String(configuration.feature);
        const foreign = configuration.bundle !== undefined && configuration.bundle !== DEPOT ? ' (foreign)' : '';
        return `${String(configuration.type)} ${String(configuration.name ?? configuration.language)}${foreign}: ${unit}`;
    });
}

/** The documents of a package that differ from those of another, by type and hid. */
function changedOf(changed: ReadonlyArray<ServiceConfiguration>, plain: ReadonlyArray<ServiceConfiguration>): Array<string> {
    return changed
        .filter((configuration, index) => JSON.stringify(configuration) !== JSON.stringify(plain[index]))
        .map((configuration) => `${String(configuration.type)} ${String(configuration._hid)}`);
}


describe('the versioned feature package', () => {
    const tree = useDeliveryTree('feature-package');

    it('holds only fixture hids made with herp-cli, and the one system layout', () => {
        const documents = [
            ...VERSIONS.flatMap((version) => featurePackage(version).configurations),
            ...Object.values(masterdataSeed()).map((content) => yaml.load(content) as ServiceConfiguration),
            ...shippingPackage(),
            ...DEPENDENT_VERSIONS.flatMap((version) => [
                dependentPackage(version).configurations,
                ...DEPENDENT_VARIANTS.map((variant) => dependentPackage(version, variant).configurations),
            ].flat()),
            ...Object.values(masterdataFeatureSeed()).map((content) => yaml.load(content) as ServiceConfiguration),
            ...featurePackage('v1', { safetyNeedsDepot: true }).configurations,
            ...yardPackage(),
        ];
        const migrations = [
            ...VERSIONS.flatMap((version) => featurePackage(version).migrations),
            ...DEPENDENT_VERSIONS.flatMap((version) => [dependentPackage(version).migrations, ...DEPENDENT_VARIANTS.map((variant) => dependentPackage(version, variant).migrations)].flat()),
        ];

        const notFixture = [...hidsIn([...documents, ...migrations])].filter((hid) => !isFixtureHex(hidHex(hid)));
        expect(notFixture).toEqual([SIDEBAR_LAYOUT]);
        expect(SystemConfigurationService.getInstance().hasHid(SIDEBAR_LAYOUT)).toBe(true);

        // The hid of every document has the prefix of its type.
        const misnamed = documents.filter((configuration) => !hidPattern(prefixOf(configuration)).test(String(configuration._hid)));
        expect(misnamed.map((configuration) => `${titleOf(configuration)} ${String(configuration._hid)}`)).toEqual([]);
        // The hids of the dependent package that no document carries are fixture hids too.
        expect([DEPOT_APP_HID, SHARER_APP_HID, YARD_APP_HID, WAREHOUSE, MASTERDATA_FEATURE].filter((hid) => !isFixtureHex(hidHex(hid)))).toEqual([]);
    });

    it('names the unit of every document in its key feature, docks and translations included', () => {
        expect(unitsOf(featurePackage('v1').configurations)).toEqual([
            'bundle safety: core',
            'entity order: core',
            'field note: core',
            'menu orders: core',
            'translation de: core',
            'feature tracking: core',
            'field trackingCode: tracking',
            'menu tracking: tracking',
            'form trackingForm: tracking',
            'entity order: tracking',
            'entity product (foreign): tracking',
            'translation de: tracking',
            'feature billing: core',
            'field invoiceNo: billing',
            'menu billing: billing',
            'form trackingForm: billing',
            'translation de: billing',
        ]);
        // v2 adds customs, v3 ships tracking's menu without the key.
        expect(unitsOf(featurePackage('v2').configurations).slice(17)).toEqual([
            'feature customs: core',
            'field customsCode: customs',
            'menu customs: customs',
            'translation de: customs',
        ]);
        expect(unitsOf(featurePackage('v3').configurations).filter((line) => line.startsWith('menu tracking'))).toEqual(['menu tracking: core']);
        // Migrations: the core has none, a feature names its own.
        expect(featurePackage('v2').migrations.map((migration) => `${migration.label}: ${migration.feature === undefined ? 'core' : FEATURE_NAMES[migration.feature]}`)).toEqual([
            'core 1.1.0: core', 'tracking 1.1.0: tracking', 'billing 1.1.0: billing',
            'core 1.2.0: core', 'tracking 1.2.0: tracking', 'billing 1.2.0: billing', 'customs 1.2.0: customs',
        ]);
        expect(featurePackage('v1').configurations.filter((configuration) => configuration.type === 'feature').map((feature) => [feature._hid, feature.enabledByDefault === true]))
            .toEqual([[TRACKING, true], [BILLING, false]]);
        expect(featurePackage('v2').configurations.find((configuration) => configuration._hid === CUSTOMS)?.enabledByDefault).toBeUndefined();
    });

    it('declares in each feature yml what the feature needs: tracking the core of masterdata, billing tracking', () => {
        for (const version of VERSIONS) {
            const shipped = featurePackage(version).configurations;
            expect({ version, safety: requiresOf(shipped, SAFETY), tracking: requiresOf(shipped, TRACKING), billing: requiresOf(shipped, BILLING) })
                .toEqual({ version, safety: undefined, tracking: NEEDS_MASTERDATA, billing: NEEDS_TRACKING });
        }
        expect(requiresOf(featurePackage('v2').configurations, CUSTOMS)).toBeUndefined();
    });

    it('lets tracking need customs too, in the list and in the folders of the image', () => {
        const shipped = featurePackage('v2', { trackingNeedsCustoms: true });
        const plain = featurePackage('v2');

        expect(requiresOf(shipped.configurations, TRACKING)).toEqual([...NEEDS_MASTERDATA, { bundle: SAFETY, feature: CUSTOMS, label: 'Customs' }]);
        expect(parseConfigurations(shipped.folders.config)).toEqual(shipped.configurations);
        // Only the yml of tracking changes.
        const changed = shipped.configurations.filter((configuration, index) => JSON.stringify(configuration) !== JSON.stringify(plain.configurations[index]));
        expect(changed.map((configuration) => `${String(configuration.type)} ${String(configuration._hid)}`)).toEqual([`feature ${TRACKING}`]);
        expect(shipped.migrations).toEqual(plain.migrations);
    });

    it('sets the requires of one unit with withRequires, and leaves the package it gets as it was', () => {
        const shipped = featurePackage('v1').configurations;
        const coreNeedsMasterdata = withRequires(shipped, SAFETY, NEEDS_MASTERDATA);
        const billingNeedsNothing = withRequires(shipped, BILLING, []);

        expect(requiresOf(coreNeedsMasterdata, SAFETY)).toEqual(NEEDS_MASTERDATA);
        expect(coreNeedsMasterdata.filter((configuration, index) => configuration !== shipped[index]).map((configuration) => configuration._hid)).toEqual([SAFETY]);
        expect(requiresOf(billingNeedsNothing, BILLING)).toEqual([]);
        expect(requiresOf(shipped, SAFETY)).toBeUndefined();
        expect(requiresOf(shipped, BILLING)).toEqual(NEEDS_TRACKING);
        expect(() => withRequires(shipped, HIDS.order, NEEDS_MASTERDATA)).toThrow(HIDS.order);
    });

    it('takes every requires off with withoutRequires, and nothing else', () => {
        const shipped = withRequires(featurePackage('v2', { trackingNeedsCustoms: true }).configurations, SAFETY, NEEDS_MASTERDATA);
        const without = withoutRequires(shipped);

        expect(without.filter((configuration) => 'requires' in configuration)).toEqual([]);
        expect(without).toEqual(withoutRequiresKey(shipped));
        expect(requiresOf(shipped, TRACKING)).toHaveLength(2);
    });

    it('lets the core of safety need the core of depot, in the list and in the folders of the image', () => {
        const shipped = featurePackage('v2', { safetyNeedsDepot: true });

        expect(requiresOf(shipped.configurations, SAFETY)).toEqual([{ bundle: DEPOT, label: 'Depot' }]);
        expect(parseConfigurations(shipped.folders.config)).toEqual(shipped.configurations);
        // Only the bundle yml changes.
        expect(changedOf(shipped.configurations, featurePackage('v2').configurations)).toEqual([`bundle ${SAFETY}`]);
    });

    it('parses from the folders of the image to the same package', () => {
        for (const version of VERSIONS) {
            const shipped = featurePackage(version);
            expect(parseConfigurations(shipped.folders.config)).toEqual(shipped.configurations);
            expect(parseMigrations(shipped.folders.migrations)).toEqual(shipped.migrations);
        }
    });

    it('becomes a package without features: no feature yml, no key, and no dock into an own object', () => {
        const stripped = withoutOwnDocks(stripFeatures(featurePackage('v1').configurations), SAFETY);
        expect(stripped.filter((configuration) => configuration.type === 'feature' || 'feature' in configuration)).toEqual([]);
        expect(stripped.map(titleOf)).toEqual([
            'bundle safety', 'entity order', 'field note', 'menu orders', 'translation de',
            'field trackingCode', 'menu tracking', 'form trackingForm', 'entity product (foreign)', 'translation de',
            'field invoiceNo', 'menu billing', 'translation de',
        ]);
        expect(stripped.find((configuration) => configuration._hid === HIDS.order)?.label).toBe('Order');
    });

    // A dock into an own object (tracking's into the core entity, billing's into tracking's form)
    // is a dock of its unit, not a second whole document, and the unit marker on a foreign dock and
    // on a translation is allowed. So the validation per unit takes every version as it is.
    it('validates every version on the masterdata seed', async () => {
        await tree.seed(masterdataSeed());
        for (const version of VERSIONS) {
            expect({ version, problems: await tree.validate(featurePackage(version).configurations, SAFETY) }).toEqual({ version, problems: [] });
        }
    });

    // Every unit requires what it reaches. Without requires, the strict check names the two docks
    // into units the feature does not require: tracking's into masterdata, billing's into tracking.
    it('requires what every version reaches: no line of the graph or of the strict check, and the two docks without requires', () => {
        const masterdata = Object.values(masterdataSeed()).map((content) => yaml.load(content) as ServiceConfiguration);
        const docks = [
            `entity "product" of feature "tracking" docks into the core of "masterdata" (${HIDS.product}), which feature "tracking" does not require — add {bundle: ${MASTERDATA}} to its requires`,
            `form "trackingForm" of feature "billing" docks into feature "tracking" (${HIDS.trackingForm}), which feature "billing" does not require — `
            + `add {bundle: ${SAFETY}, feature: ${TRACKING}} to its requires`,
        ];
        for (const version of VERSIONS) {
            const declared = featurePackage(version).configurations;
            expect({ version, lines: lintOf(declared, SAFETY, masterdata) }).toEqual({ version, lines: { graph: [], strict: [] } });
            expect({ version, lines: lintOf(withoutRequires(declared), SAFETY, masterdata) }).toEqual({ version, lines: { graph: [], strict: docks } });
        }
    });
});

describe('the dependent package', () => {
    const tree = useDeliveryTree('dependent-package');

    /** What the core of depot needs, and what each feature needs, as a1 states it. */
    const CORE_NEEDS = [{ bundle: SAFETY, label: 'Safety net' }];
    const INVOICING_NEEDS = [{ bundle: SAFETY, feature: BILLING, label: 'Billing' }, { bundle: DEPOT, feature: LEDGER, label: 'Ledger' }];
    const CUSTOMS_DESK_NEEDS = [{ bundle: SAFETY, feature: CUSTOMS, label: 'Customs' }];

    it('names the unit of every document, puts invoicing before ledger, and states what each unit needs', () => {
        const shipped = dependentPackage('a1');

        expect(shipped.version).toBe('1.0.0');
        expect(dependentUnitsOf(shipped.configurations)).toEqual([
            'bundle depot: core',
            'entity shipment: core',
            'field shipmentNo: core',
            'form shipmentForm: core',
            'menu depot: core',
            'translation de: core',
            'entity order (foreign): core',
            'feature invoicing: core',
            'form invoicingForm: invoicing',
            'menu invoicing: invoicing',
            'feature ledger: core',
            'field ledgerNo: ledger',
            'entity shipment: ledger',
            'feature customsDesk: core',
            'menu customsDesk: customsDesk',
        ]);
        expect({
            core: requiresOf(shipped.configurations, DEPOT),
            invoicing: requiresOf(shipped.configurations, INVOICING),
            ledger: requiresOf(shipped.configurations, LEDGER),
            customsDesk: requiresOf(shipped.configurations, CUSTOMS_DESK),
        }).toEqual({ core: CORE_NEEDS, invoicing: INVOICING_NEEDS, ledger: undefined, customsDesk: CUSTOMS_DESK_NEEDS });
        // The core form places a field of the core of safety, the menu hangs below safety's menu, and
        // the core docks its field into safety's order.
        expect(JSON.stringify(shipped.configurations.find((configuration) => configuration._hid === DEPOT_HIDS.shipmentForm))).toContain(HIDS.note);
        expect(shipped.configurations.find((configuration) => configuration._hid === DEPOT_HIDS.depotMenu)?.parent).toBe(HIDS.ordersMenu);
        expect(shipped.configurations.find((configuration) => configuration._hid === HIDS.order)?.fields).toEqual({ shipmentNo: DEPOT_HIDS.shipmentNo });
        // invoicing's form places billing's field and ledger's.
        expect(JSON.stringify(shipped.configurations.find((configuration) => configuration._hid === DEPOT_HIDS.invoicingForm))).toEqual(expect.stringContaining(HIDS.invoiceNo));
        expect(JSON.stringify(shipped.configurations.find((configuration) => configuration._hid === DEPOT_HIDS.invoicingForm))).toEqual(expect.stringContaining(DEPOT_HIDS.ledgerNo));
        expect(shipped.migrations.map((migration) => `${migration.label}: ${migration.feature === undefined ? 'core' : DEPOT_FEATURE_NAMES[migration.feature]}`)).toEqual(['core 1.0.0: core']);
    });

    // A dock places only what its own app delivers: billing's field sits in an entity that ledger
    // owns, and ledger's dock into shipment stays as in a1.
    it('gives ledger a need of billing in a2, an entity of its own that holds billing\'s field, and a migration of ledger on it', () => {
        const shipped = dependentPackage('a2');

        expect(shipped.version).toBe('1.1.0');
        expect(requiresOf(shipped.configurations, LEDGER)).toEqual([{ bundle: SAFETY, feature: BILLING, label: 'Billing' }]);
        expect(shipped.configurations.find((configuration) => configuration._hid === DEPOT_HIDS.shipment && configuration.feature === LEDGER)?.fields)
            .toEqual({ ledgerNo: DEPOT_HIDS.ledgerNo });
        expect(shipped.configurations.find((configuration) => configuration._hid === DEPOT_HIDS.ledgerEntry))
            .toMatchObject({ type: 'entity', bundle: DEPOT, feature: LEDGER, name: 'ledgerEntry', fields: { ledgerNo: DEPOT_HIDS.ledgerNo, invoiceNo: HIDS.invoiceNo } });
        expect(shipped.migrations.map((migration) => `${migration.label}: ${migration.feature === undefined ? 'core' : DEPOT_FEATURE_NAMES[migration.feature]}`))
            .toEqual(['core 1.0.0: core', 'ledger 1.1.0: ledger']);
        expect(shipped.migrations[1]?.operations).toEqual([{ action: 'setDefault', params: { entity: 'ledgerEntry', bundle: 'depot', name: 'invoiceNo', default: '-' } }]);
        expect(changedOf(shipped.configurations, dependentPackage('a1').configurations)).toEqual([`feature ${LEDGER}`, `entity ${DEPOT_HIDS.ledgerEntry}`]);
    });

    it('changes only what each variant names', () => {
        const plain = dependentPackage('a1');
        const changed = (variant: typeof DEPENDENT_VARIANTS[number]): Array<string> => changedOf(dependentPackage('a1', variant).configurations, plain.configurations);

        expect(Object.fromEntries(DEPENDENT_VARIANTS.map((variant) => [variant, changed(variant)]))).toEqual({
            withCycle: [`feature ${LEDGER}`],
            withCoreIntoOwnFeature: [`menu ${DEPOT_HIDS.depotMenu}`],
            withForeignReach: [`form ${DEPOT_HIDS.shipmentForm}`],
            withMissingBundle: [`bundle ${DEPOT}`],
            withAppLessFeature: [`feature ${INVOICING}`, `form ${DEPOT_HIDS.invoicingForm}`],
            withCoreMigrationIntoFeature: [],
        });
        const variant = (name: typeof DEPENDENT_VARIANTS[number]): Array<ServiceConfiguration> => dependentPackage('a1', name).configurations;
        expect(requiresOf(variant('withCycle'), LEDGER)).toEqual([{ bundle: DEPOT, feature: INVOICING, label: 'Invoicing' }]);
        expect(variant('withCoreIntoOwnFeature').find((configuration) => configuration._hid === DEPOT_HIDS.depotMenu)?.parent).toBe(DEPOT_HIDS.invoicingMenu);
        expect(JSON.stringify(variant('withForeignReach').find((configuration) => configuration._hid === DEPOT_HIDS.shipmentForm))).toContain(HIDS.title);
        expect(requiresOf(variant('withMissingBundle'), DEPOT)).toEqual([...CORE_NEEDS, { bundle: WAREHOUSE, label: 'Warehouse' }]);
        expect(requiresOf(variant('withAppLessFeature'), INVOICING)).toEqual([...INVOICING_NEEDS, { bundle: MASTERDATA, feature: MASTERDATA_FEATURE, label: 'Catalog' }]);
        expect(JSON.stringify(variant('withAppLessFeature').find((configuration) => configuration._hid === DEPOT_HIDS.invoicingForm))).toContain(MASTERDATA_FEATURE_FIELD);
        // The core migration that sets a default on the field only ledger docks into shipment.
        expect(dependentPackage('a1', 'withCoreMigrationIntoFeature').migrations.map((migration) => [migration.label, migration.feature, migration.operations[0]?.params])).toEqual([
            ['core 1.0.0', undefined, { entity: 'shipment', bundle: 'depot', name: 'shipmentNo', default: '-' }],
            ['core into ledger 1.0.0', undefined, { entity: 'shipment', bundle: 'depot', name: 'ledgerNo', default: '-' }],
        ]);
    });

    // A hid is a type prefix and a hex of its own: the action block of a menu gets its own hex too.
    it('gives every hid a hex of its own: no hex of the package stands under two prefixes', () => {
        const documents = DEPENDENT_VERSIONS.flatMap((version) => [undefined, ...DEPENDENT_VARIANTS].flatMap((variant) => dependentPackage(version, variant).configurations));
        const seeded = Object.values(masterdataFeatureSeed()).map((content) => yaml.load(content) as ServiceConfiguration);
        const prefixes = new Map<string, Set<string>>();
        for (const hid of [...hidsIn([...documents, ...seeded]), DEPOT_APP_HID, SHARER_APP_HID]) {
            const hex = hidHex(hid);
            prefixes.set(hex, (prefixes.get(hex) ?? new Set<string>()).add(hid.slice(0, hid.lastIndexOf('.'))));
        }

        expect([...prefixes.entries()].filter(([, used]) => used.size > 1).map(([hex, used]) => `${hex}: ${[...used].join(', ')}`)).toEqual([]);
    });

    it('parses from the folders of the image to the same package, every version and variant', () => {
        for (const version of DEPENDENT_VERSIONS) {
            for (const variant of [undefined, ...DEPENDENT_VARIANTS]) {
                const shipped = dependentPackage(version, variant);
                expect({ version, variant, configurations: parseConfigurations(shipped.folders.config) }).toEqual({ version, variant, configurations: shipped.configurations });
                expect({ version, variant, migrations: parseMigrations(shipped.folders.migrations) }).toEqual({ version, variant, migrations: shipped.migrations });
            }
        }
    });

    it('seeds the feature of masterdata that no app delivers, with its field', () => {
        const seeded = Object.values(masterdataFeatureSeed()).map((content) => yaml.load(content) as ServiceConfiguration);

        expect(seeded.map((document) => `${String(document.type)} ${String(document._hid)} ${String(document.bundle)} ${String(document.feature)}`)).toEqual([
            `feature ${MASTERDATA_FEATURE} ${MASTERDATA} undefined`,
            `field ${MASTERDATA_FEATURE_FIELD} ${MASTERDATA} ${MASTERDATA_FEATURE}`,
        ]);
    });

    it('validates a1 with invoicing and ledger on a tree that holds safety v1 with billing', async () => {
        await tree.seed(masterdataSeed());
        const safety = featurePackage('v1').configurations;
        await tree.deliver(safety, FEATURE_APP, undefined, safety);
        const shipped = dependentPackage('a1').configurations;
        const selected = shipped.filter((document) => document.type === 'feature'
            ? document._hid !== CUSTOMS_DESK
            : document.feature === undefined || document.feature === INVOICING || document.feature === LEDGER);

        expect(await tree.validate(selected, DEPOT, shipped)).toEqual([]);
    });

    // What an update to a2 delivers, and every reapply after it: billing is on by then.
    it('validates a2 with ledger on a tree that holds safety v1 with billing', async () => {
        await tree.seed(masterdataSeed());
        const safety = featurePackage('v1').configurations;
        await tree.deliver(safety, FEATURE_APP, undefined, safety);
        const shipped = dependentPackage('a2').configurations;
        const selected = shipped.filter((document) => (document.type === 'feature' ? document._hid === LEDGER : document.feature === undefined || document.feature === LEDGER));

        expect(await tree.validate(selected, DEPOT, shipped)).toEqual([]);
    });

    it('requires what every version reaches, on a tree that holds safety v1: no line of the graph or of the strict check', () => {
        const masterdata = Object.values(masterdataSeed()).map((content) => yaml.load(content) as ServiceConfiguration);
        const safety = withoutOwnDocks(featurePackage('v1').configurations, SAFETY).filter((configuration) => configuration.bundle !== MASTERDATA);
        for (const version of DEPENDENT_VERSIONS) {
            expect({ version, lines: lintOf(dependentPackage(version).configurations, DEPOT, [...masterdata, ...safety]) }).toEqual({ version, lines: { graph: [], strict: [] } });
        }
    });
});

/**
 * The lines of the requirement graph (problems and strict lines together) and of the strict
 * reference check of a whole package on a tree, the way a plan asks them.
 */
function lintOf(whole: ReadonlyArray<ServiceConfiguration>, ownBundle: string, tree: ReadonlyArray<ServiceConfiguration>): { graph: Array<string>; strict: Array<string> } {
    const names = new UnitNames(whole, tree);
    const source = requirementSourceOf({ packages: [whole], documents: tree });
    const isSystem = (hid: string): boolean => SystemConfigurationService.getInstance().hasHid(hid);
    const graph = requirementGraphProblems({ whole, ownBundle, names, source });
    return {
        graph: [...graph.problems, ...graph.strict],
        strict: strictReferenceProblems({
            whole, ownBundle, names, index: unitIndexOf({ packages: [{ configurations: whole, ownBundle }], documents: tree, isSystem }), allowedUnitsOf: (unit) => allowedUnitsOf(unit, source),
        }),
    };
}
