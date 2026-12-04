import { jest } from '@jest/globals';
import type { IMigrationOperation, IValues } from 'herp-types';
import ConfigurationService from '../../configurations/ConfigurationService.js';
import { appConfigurationGroups, dependencyFirst, type IAppConfigurationGroup, type ServiceConfiguration } from './appConfigurationGroups.js';
import { FIXTURE_FEATURE, FIXTURE_FEATURE_HID, fixtureHid } from '../../../../test/configTree/configTree.js';
import { CUSTOMS_DESK, DEPOT, DEPOT_APP, DEPOT_APP_HID, INVOICING, LEDGER, dependentPackage } from '../../../../test/delivery/dependentPackage.js';
import { breakAfter, otherApps, planInContext, useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { FEATURE_APP, featurePackage, masterdataSeed } from '../../../../test/delivery/featurePackage.js';

/**
 * @file Specs of the groups an app's delivery is applied in. A group is the app's own when it is the
 * bundle of its manifest or ships its bundle config: it is delivered as its owner. Every other group
 * belongs to another party and is a dock: its entities get fields docked and nothing else, its
 * documents and fields get list entries only. The own groups come first, so what a dock places
 * exists by the time it is docked. An own group writes its features first, right after its bundle,
 * and its operations name the feature a document belongs to. The operations of a dock name none.
 *
 * Per unit: every owner document of an own bundle is in one owner group, the core and the
 * features together. A dock of a feature into an object of another unit of an own bundle is a dock
 * group of its own, one per bundle and delivering unit, as is every dock into a foreign bundle. All
 * dock groups follow all owner groups. The roles come from the whole package when the delivered
 * documents are a selection of it, and each group keeps the positions of its documents.
 *
 * In the order of `requires`: inside an owner group, every feature yml comes after the ymls of the
 * features it needs, directly or through other units, and its position moves with it. An owner
 * group comes after the owner groups its units need. Groups that need each other in a circle keep
 * the package order, as does everything no requirement decides (dependencyFirst, also for three
 * items in a circle and for a need reached through another item). The dock groups keep their
 * delivered order. On the delivery harness: a run that breaks right after the first feature yml
 * leaves the dependency installed, so a reapply passes.
 */

const OWN_BUNDLE = 'Bundle.a00000000000000000000001';
const SECOND_BUNDLE = 'Bundle.a00000000000000000000002';
const FOREIGN_BUNDLE = 'Bundle.b00000000000000000000001';
const ORDER_HID = 'Entity.a00000000000000000000010';
const PRODUCT_HID = 'Entity.b00000000000000000000010';
const PRICE_HID = 'Field__document.a00000000000000000000020';
const FORM_HID = 'Form.a00000000000000000000030';
const PRODUCT_FORM_HID = 'Form.b00000000000000000000030';
const LAYOUT = 'Layout.b00000000000000000000040';

const slot = (slotId: string, field: string): Record<string, unknown> => ({ slotId, element: { field: { fieldReference: field } } });

const own = (): Array<ServiceConfiguration> => [
    { type: 'entity', _hid: ORDER_HID, bundle: OWN_BUNDLE, name: 'order', label: 'Order', fields: { price: PRICE_HID } },
    { type: 'field', _hid: PRICE_HID, bundle: OWN_BUNDLE, name: 'price', fieldType: 'document', label: 'Price' },
    { type: 'form', _hid: FORM_HID, bundle: OWN_BUNDLE, name: 'orderForm', label: 'Order', layouts: [] },
];

const docks = (): Array<ServiceConfiguration> => [
    { type: 'entity', _hid: PRODUCT_HID, bundle: FOREIGN_BUNDLE, name: 'product', fields: { price: PRICE_HID } },
    { type: 'form', _hid: PRODUCT_FORM_HID, bundle: FOREIGN_BUNDLE, name: 'productForm', layouts: [{ layout: LAYOUT, slots: [slot('price-data', PRICE_HID)] }] },
];

const actions = (operations: Array<IMigrationOperation>): Array<string> => operations.map((operation) => operation.action);

describe('appConfigurationGroups', () => {

    beforeEach(() => {
        jest.spyOn(ConfigurationService.getInstance(), 'getConfigurationsByType').mockResolvedValue([
            { _hid: OWN_BUNDLE, type: 'bundle', name: 'ordermanagement', label: 'Ordermanagement' },
            { _hid: FOREIGN_BUNDLE, type: 'bundle', name: 'masterdata', label: 'Masterdata' },
        ] as Array<IValues> as never);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });


    it('delivers the bundle of the manifest as its owner, also without the bundle config', async () => {
        const { groups, unresolved } = await appConfigurationGroups(own() as never, OWN_BUNDLE);

        expect(unresolved).toEqual([]);
        expect(groups).toHaveLength(1);
        expect(groups[0].owned).toBe(true);
        expect(actions(groups[0].operations)).toEqual(['ensureEntity', 'ensureField', 'ensureFieldInEntity', 'ensureForm']);
        const form = groups[0].operations.find((operation) => operation.action === 'ensureForm');
        const field = groups[0].operations.find((operation) => operation.action === 'ensureField');
        expect(form?.params.delivery).toBe('owner');
        expect(field?.params.delivery).toBe('owner');
    });

    it('delivers a second bundle as its owner when the app ships its bundle config', async () => {
        const second = [
            { type: 'bundle', _hid: SECOND_BUNDLE, name: 'second', label: 'Second' },
            { type: 'form', _hid: FORM_HID, bundle: SECOND_BUNDLE, name: 'otherForm', label: 'Other', layouts: [] },
        ];
        const { groups } = await appConfigurationGroups(second as never, OWN_BUNDLE);

        expect(groups[0].owned).toBe(true);
        expect(actions(groups[0].operations)).toEqual(['ensureBundle', 'ensureForm']);
    });

    it('delivers into the bundle of another party as a dock only', async () => {
        const { groups, unresolved } = await appConfigurationGroups(docks() as never, OWN_BUNDLE);

        expect(unresolved).toEqual([]);
        expect(groups[0].owned).toBe(false);
        expect(groups[0].bundleName).toBe('masterdata');
        // The entity itself is never written: only the field is docked into it.
        expect(groups[0].operations).toEqual([
            { action: 'ensureFieldInEntity', params: { entity: 'product', key: 'price', field: PRICE_HID, bundle: 'masterdata', bundleHid: FOREIGN_BUNDLE } },
            {
                action: 'ensureForm',
                params: {
                    _hid: PRODUCT_FORM_HID, name: 'productForm', bundle: 'masterdata', bundleHid: FOREIGN_BUNDLE, delivery: 'dock',
                    layouts: [{ layout: LAYOUT, slots: [slot('price-data', PRICE_HID)] }],
                },
            },
        ]);
    });

    // A writer files a document of a feature below the folder of that feature, which it finds by the
    // yml of the feature. So the feature is written before the entity that names it.
    it('writes the features of an own bundle first and names the feature of each document that belongs to one', async () => {
        const shipped: Array<ServiceConfiguration> = [
            ...own().map((configuration) => (configuration.type === 'field' ? configuration : { ...configuration, feature: FIXTURE_FEATURE_HID })),
            { type: 'feature', _hid: FIXTURE_FEATURE_HID, bundle: OWN_BUNDLE, name: FIXTURE_FEATURE, label: 'Tracking' },
        ];
        const { groups, unresolved } = await appConfigurationGroups(shipped, OWN_BUNDLE);

        expect(unresolved).toEqual([]);
        expect(groups).toHaveLength(1);
        expect(groups[0].operations.map((operation) => [operation.action, operation.params.delivery, 'feature' in operation.params ? operation.params.feature : '-'])).toEqual([
            ['ensureFeature', 'owner', '-'],
            ['ensureEntity', 'owner', FIXTURE_FEATURE_HID],
            ['ensureField', 'owner', '-'],
            ['ensureFieldInEntity', undefined, '-'],
            ['ensureForm', 'owner', FIXTURE_FEATURE_HID],
        ]);
    });

    // A dock adds entries to a document of another party. Which feature that document belongs to is
    // its owner's to say, so the operations of a dock name none, whatever the dock document holds.
    it('names no feature in a dock', async () => {
        const docked: Array<ServiceConfiguration> = docks().map((configuration) => ({ ...configuration, feature: FIXTURE_FEATURE_HID }));
        const { groups } = await appConfigurationGroups(docked, OWN_BUNDLE);
        const withoutFeature = await appConfigurationGroups(docks(), OWN_BUNDLE);

        expect(groups[0].owned).toBe(false);
        expect(groups[0].operations.filter((operation) => 'feature' in operation.params)).toEqual([]);
        expect(groups[0].operations).toEqual(withoutFeature.groups[0].operations);
    });

    it('puts the own groups first, whatever the delivered order', async () => {
        const { groups } = await appConfigurationGroups([...docks(), ...own()] as never, OWN_BUNDLE);

        expect(groups.map((group) => [group.bundleName, group.owned])).toEqual([['ordermanagement', true], ['masterdata', false]]);
    });

    describe('per unit', () => {
        const FEATURE = FIXTURE_FEATURE_HID;
        const SIBLING = fixtureHid('Feature', 'featureSibling');
        const feature = (hid: string, name: string): ServiceConfiguration => ({ type: 'feature', _hid: hid, bundle: OWN_BUNDLE, name, label: name });
        /** A feature's placement into the core form: dock-shaped, the same hid as the core form. */
        const placement = (unit: string): ServiceConfiguration => ({
            type: 'form', _hid: FORM_HID, bundle: OWN_BUNDLE, name: 'orderForm', feature: unit, layouts: [{ layout: LAYOUT, slots: [slot(`slot-${unit}`, PRICE_HID)] }],
        });
        /** A group as one line: its bundle, its role, the feature of its unit, and its operations with their delivery and key. */
        const shown = (group: IAppConfigurationGroup): Array<string> => [
            `${group.bundleName} ${group.role}${group.unit ? ` of ${group.unit.feature ?? 'the core'}` : ''}`,
            ...group.operations.map((operation) => `  ${operation.action} ${String(operation.params.delivery)}${'feature' in operation.params ? ` feature ${String(operation.params.feature)}` : ''}`),
        ];

        // A feature that places a field into the form of the core docks into it. The form stays the
        // core's: the operations of the dock name no feature, so the writer keeps the stored key.
        it('captures the core and a feature as one owner group, and the dock of the feature into the core form as a dock group of its own', async () => {
            const { groups, unresolved } = await appConfigurationGroups([...own(), feature(FEATURE, 'tracking'), placement(FEATURE)], OWN_BUNDLE);

            expect(unresolved).toEqual([]);
            expect(groups.map(shown)).toEqual([
                [
                    'ordermanagement owner',
                    '  ensureFeature owner',
                    '  ensureEntity owner',
                    '  ensureField owner',
                    '  ensureFieldInEntity undefined',
                    '  ensureForm owner',
                ],
                [
                    `ordermanagement dock of ${FEATURE}`,
                    '  ensureForm dock',
                ],
            ]);
            expect(groups.map((group) => [group.owned, group.unit])).toEqual([[true, undefined], [true, { bundle: OWN_BUNDLE, feature: FEATURE }]]);
            expect(groups[1].operations[0].params.layouts).toEqual([{ layout: LAYOUT, slots: [slot(`slot-${FEATURE}`, PRICE_HID)] }]);
        });

        it('keeps the position of every document in the delivered list', async () => {
            const delivered = [placement(FEATURE), ...own(), feature(FEATURE, 'tracking')];
            const { groups } = await appConfigurationGroups(delivered, OWN_BUNDLE);

            expect(groups.map((group) => group.positions)).toEqual([[1, 2, 3, 4], [0]]);
            for (const group of groups) {
                expect(group.positions.map((position) => delivered[position])).toEqual(group.configurations);
            }
        });

        // Every feature yml is written before any document of the run: a writer files a document of
        // a feature below the folder it finds by that yml.
        it('runs every ensureFeature before the first document, wherever the ymls and the docks lie in the package', async () => {
            const delivered = [placement(SIBLING), ...docks().map((document) => ({ ...document, feature: FEATURE })), ...own(), feature(FEATURE, 'tracking'), feature(SIBLING, 'billing')];
            const { groups } = await appConfigurationGroups(delivered, OWN_BUNDLE);
            const actions = groups.flatMap((group) => group.operations.map((operation) => operation.action));

            expect(actions.slice(0, 2)).toEqual(['ensureFeature', 'ensureFeature']);
            expect(actions.filter((action) => action === 'ensureFeature')).toHaveLength(2);
        });

        it('puts every dock group after every owner group, own docks included, each dock group in its delivered order', async () => {
            const second: Array<ServiceConfiguration> = [
                { type: 'bundle', _hid: SECOND_BUNDLE, name: 'second', label: 'Second' },
                { type: 'menu', _hid: fixtureHid('Menu', 'menu'), bundle: SECOND_BUNDLE, name: 'secondMenu', label: 'Second' },
            ];
            const delivered = [
                { ...docks()[1], feature: FEATURE },
                placement(FEATURE),
                ...second,
                ...own(),
                feature(FEATURE, 'tracking'),
            ];
            const { groups } = await appConfigurationGroups(delivered, OWN_BUNDLE);

            expect(groups.map((group) => `${group.bundleName} ${group.role}`)).toEqual([
                'second owner',
                'ordermanagement owner',
                'masterdata dock',
                'ordermanagement dock',
            ]);
        });

        it('gives each delivering unit its own dock group into one bundle', async () => {
            const delivered = [...own(), feature(FEATURE, 'tracking'), feature(SIBLING, 'billing'), placement(FEATURE), placement(SIBLING), docks()[1], { ...docks()[1], feature: SIBLING }];
            const { groups } = await appConfigurationGroups(delivered, OWN_BUNDLE);

            expect(groups.map((group) => `${group.bundleName} ${group.role}${group.unit ? ` of ${group.unit.feature ?? 'the core'}` : ''}: ${group.configurations.length}`)).toEqual([
                'ordermanagement owner: 5',
                `ordermanagement dock of ${FEATURE}: 1`,
                `ordermanagement dock of ${SIBLING}: 1`,
                'masterdata dock of the core: 1',
                `masterdata dock of ${SIBLING}: 1`,
            ]);
        });

        // A reapply delivers the installed features only. A feature that is only already there is
        // not selected, while the dock of an installed feature into its form is. The whole package
        // says it is a dock.
        it('takes the roles from the whole package when the delivered documents are a selection of it', async () => {
            const owner: ServiceConfiguration = { type: 'form', _hid: FORM_HID, bundle: OWN_BUNDLE, name: 'orderForm', feature: FEATURE, label: 'Order', layouts: [] };
            const whole = [...own().filter((document) => document.type !== 'form'), feature(FEATURE, 'tracking'), owner, feature(SIBLING, 'billing'), placement(SIBLING)];
            const selected = whole.filter((document) => document !== owner && document._hid !== FEATURE);

            const { groups } = await appConfigurationGroups(selected, OWN_BUNDLE, { package: whole });
            const alone = await appConfigurationGroups(selected, OWN_BUNDLE);

            expect(groups.map(shown)).toEqual([
                [
                    'ordermanagement owner',
                    '  ensureFeature owner',
                    '  ensureEntity owner',
                    '  ensureField owner',
                    '  ensureFieldInEntity undefined',
                ],
                [
                    `ordermanagement dock of ${SIBLING}`,
                    '  ensureForm dock',
                ],
            ]);
            // Asked of the selection alone, the placement is the only document of its hid and would be written as the owner of the form.
            expect(alone.groups.map(shown)[0]).toContain(`  ensureForm owner feature ${SIBLING}`);
        });

        // An owner group and a dock group point at one bundle nobody can name.
        it('names a bundle that is neither shipped nor known once, though an owner group and a dock group point at it', async () => {
            const unknown = 'Bundle.6b0ec9b83caded9f7e4c5f6b';
            jest.spyOn(ConfigurationService.getInstance(), 'getConfigurationsByType').mockResolvedValue([]);
            const configurations: Array<ServiceConfiguration> = [
                { _hid: FIXTURE_FEATURE_HID, type: 'feature', bundle: unknown, name: FIXTURE_FEATURE, label: 'Tracking' },
                { _hid: FORM_HID, type: 'form', bundle: unknown, name: 'orderForm', label: 'Order', layouts: [] },
                { _hid: FORM_HID, type: 'form', bundle: unknown, feature: FIXTURE_FEATURE_HID, name: 'orderForm', layouts: [{ layout: LAYOUT, slots: [slot('right', PRICE_HID)] }] },
            ];

            const { groups, unresolved } = await appConfigurationGroups(configurations, unknown);

            expect(groups).toEqual([]);
            expect(unresolved).toEqual([`bundle "${unknown}" is neither shipped by the app nor known to this instance`]);
        });

        it('gives a package without features one owner group per own bundle, one dock group per foreign bundle', async () => {
            const { groups } = await appConfigurationGroups([...docks(), ...own()], OWN_BUNDLE);

            expect(groups.map((group) => [group.bundleName, group.owned, group.role, group.unit])).toEqual([
                ['ordermanagement', true, 'owner', undefined],
                ['masterdata', false, 'dock', { bundle: OWN_BUNDLE }],
            ]);
        });
    });

    // A run that breaks leaves what it wrote before the break. Written dependency first, a feature
    // yml never lies in the tree without the ymls of what it requires.
    describe('in the order of what the units require', () => {
        const TRACKING = FIXTURE_FEATURE_HID;
        /** A feature yml of the own bundle with what it requires. */
        const feature = (hid: string, name: string, requires: Array<Record<string, string>> = []): ServiceConfiguration => ({
            type: 'feature', _hid: hid, bundle: OWN_BUNDLE, name, label: name, ...(requires.length > 0 ? { requires } : {}),
        });
        /** A requirement on a feature of the own bundle. */
        const ownFeature = (hid: string): Record<string, string> => ({ bundle: OWN_BUNDLE, feature: hid });
        /** The second bundle as the package ships it: its bundle yml with what its core requires, and a menu. */
        const second = (requires: Array<Record<string, string>>): Array<ServiceConfiguration> => [
            { type: 'bundle', _hid: SECOND_BUNDLE, name: 'second', label: 'Second', requires },
            { type: 'menu', _hid: fixtureHid('Menu', 'menu'), bundle: SECOND_BUNDLE, name: 'secondMenu', label: 'Second' },
        ];
        /** The names of the features a group writes, in the order of its operations. */
        const featuresWritten = (group: IAppConfigurationGroup): Array<string> => group.operations
            .filter((operation) => operation.action === 'ensureFeature')
            .map((operation) => String(operation.params.name));
        /** Each document of a group is the one at its position in the delivered list. */
        const expectPaired = (groups: Array<IAppConfigurationGroup>, delivered: Array<ServiceConfiguration>): void => {
            for (const group of groups) {
                expect(group.positions.map((position) => delivered[position])).toEqual(group.configurations);
            }
        };

        it('writes the yml of a feature after the yml of the feature it requires, though it comes first in the package, and moves its position with it', async () => {
            const delivered = [...own(), feature(INVOICING, 'invoicing', [ownFeature(LEDGER)]), feature(LEDGER, 'ledger'), feature(CUSTOMS_DESK, 'customsDesk')];
            const { groups } = await appConfigurationGroups(delivered, OWN_BUNDLE);

            expect(groups).toHaveLength(1);
            expect(featuresWritten(groups[0])).toEqual(['ledger', 'invoicing', 'customsDesk']);
            expect(groups[0].positions).toEqual([0, 1, 2, 4, 3, 5]);
            expectPaired(groups, delivered);
        });

        // Each feature yml comes right after every feature yml it needs, directly or through others,
        // those in package order. Where nothing is needed, the package order stays.
        it('puts what a feature needs, directly or not, right before it, and keeps the package order where nothing is needed', async () => {
            const delivered = [
                feature(INVOICING, 'invoicing', [ownFeature(LEDGER)]),
                feature(CUSTOMS_DESK, 'customsDesk'),
                feature(LEDGER, 'ledger', [ownFeature(TRACKING)]),
                feature(TRACKING, 'tracking'),
                ...own(),
            ];
            const { groups } = await appConfigurationGroups(delivered, OWN_BUNDLE);

            expect(featuresWritten(groups[0])).toEqual(['tracking', 'ledger', 'invoicing', 'customsDesk']);
            expectPaired(groups, delivered);
        });

        it('writes the owner group of a bundle before the owner group of a bundle whose core requires it, though that comes first in the package', async () => {
            const delivered = [...second([{ bundle: OWN_BUNDLE, label: 'Ordermanagement' }]), ...docks(), ...own()];
            const { groups, unresolved } = await appConfigurationGroups(delivered, OWN_BUNDLE);

            expect(unresolved).toEqual([]);
            expect(groups.map((group) => `${group.bundleName} ${group.role}`)).toEqual(['ordermanagement owner', 'second owner', 'masterdata dock']);
            expectPaired(groups, delivered);
        });

        // invoicing needs the core of second, which needs ledger: the two owner groups need each
        // other, while no unit needs itself. The groups keep their package order, and inside the
        // group of ordermanagement ledger still comes before invoicing.
        it('keeps the package order of owner groups that need each other in a circle, and orders the feature ymls inside by what they need', async () => {
            const delivered = [
                ...second([ownFeature(LEDGER)]),
                ...own(),
                feature(INVOICING, 'invoicing', [{ bundle: SECOND_BUNDLE }]),
                feature(LEDGER, 'ledger'),
            ];
            const { groups } = await appConfigurationGroups(delivered, OWN_BUNDLE);

            expect(groups.map((group) => `${group.bundleName} ${group.role}`)).toEqual(['second owner', 'ordermanagement owner']);
            expect(featuresWritten(groups[1])).toEqual(['ledger', 'invoicing']);
            expectPaired(groups, delivered);
        });

        // A dock only adds entries to an object that is there already: the owner groups wrote it.
        it('keeps the dock groups in their delivered order, whatever their units require', async () => {
            const delivered = [
                { ...docks()[0], feature: LEDGER },
                docks()[1],
                ...own(),
                feature(LEDGER, 'ledger'),
            ];
            const { groups } = await appConfigurationGroups(delivered, OWN_BUNDLE);

            expect(groups.map((group) => `${group.bundleName} ${group.role}${group.unit ? ` of ${group.unit.feature ?? 'the core'}` : ''}`)).toEqual([
                'ordermanagement owner',
                `masterdata dock of ${LEDGER}`,
                'masterdata dock of the core',
            ]);
        });
    });
});

// The order the owner groups and the feature ymls are written in. A need reached through another
// item counts like a direct one.
describe('dependencyFirst', () => {
    /** Items by name, and what each needs directly. */
    const order = (items: Array<string>, needs: Record<string, Array<string>>): Array<string> => dependencyFirst(items, (item, other) => (needs[item] ?? []).includes(other));

    it('keeps the order of three items that need each other in a circle', () => {
        expect(order(['a', 'b', 'c'], { a: ['b'], b: ['c'], c: ['a'] })).toEqual(['a', 'b', 'c']);
    });

    it('puts what an item needs before it in list order, also what it needs only through another item', () => {
        expect(order(['a', 'x', 'q', 'p'], { a: ['q', 'p'], p: ['x'] })).toEqual(['x', 'q', 'p', 'a']);
    });
});

describe('appConfigurationGroups on a configuration tree', () => {
    const tree = useDeliveryTree('configuration-groups');
    const DEPOT_CONTEXT = (): ReturnType<typeof otherApps> => otherApps({ runner: DEPOT_APP_HID, apps: [] });
    const DEPOT_FOLDER = 'depot/features';

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
        // invoicing requires billing of safety, and the core of depot requires the core of safety.
        await tree.deliver(featurePackage('v1').configurations, FEATURE_APP);
    });

    /** The feature ymls of depot that lie in the tree. */
    async function depotFeatureYmls(): Promise<Array<string>> {
        return [...(await tree.files()).keys()].filter((path) => path.startsWith(`${DEPOT_FOLDER}/`) && path.endsWith('.feature.yml'));
    }

    // invoicing comes first in the package and requires ledger. A break right after the first
    // feature yml leaves ledger installed and invoicing not. A reapply switches nothing on, so it
    // would refuse an installed invoicing without ledger.
    it('leaves the dependency installed when a run breaks right after the first feature yml, and a reapply then passes', async () => {
        const whole = dependentPackage('a1').configurations;
        const install = await planInContext({ configurations: whole }, DEPOT, 'install', [INVOICING], DEPOT_CONTEXT());
        expect(install.problems).toEqual([]);
        const changes = await tree.review(install.configurations, DEPOT, whole);
        expect(changes.map((change) => change.hid)).toEqual(install.configurations.map((document) => String(document._hid)));

        await expect(tree.apply(install.configurations, DEPOT_APP, breakAfter('ensureFeature', ''), whole)).rejects.toThrow(/broken on purpose after ensureFeature ledger/);
        expect(await depotFeatureYmls()).toEqual([`${DEPOT_FOLDER}/ledger/ledger.feature.yml`]);

        const reapply = await planInContext({ configurations: whole }, DEPOT, 'reapply', undefined, DEPOT_CONTEXT());
        expect(reapply.problems).toEqual([]);
        expect(await tree.validate(reapply.configurations, DEPOT, whole)).toEqual([]);
        await tree.deliver(reapply.configurations, DEPOT_APP, undefined, whole);

        expect(await depotFeatureYmls()).toEqual([`${DEPOT_FOLDER}/ledger/ledger.feature.yml`]);
        expect(reapply.features.filter((unit) => unit.selected).map((unit) => unit.name)).toEqual(['ledger']);
    });
});
