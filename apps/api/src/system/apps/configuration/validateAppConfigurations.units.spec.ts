import * as yaml from 'js-yaml';
import { fixtureHid } from '../../../../test/configTree/configTree.js';
import { useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import { WAREHOUSE } from '../../../../test/delivery/dependentPackage.js';
import {
    BILLING, FEATURE_APP, HIDS, MASTERDATA, SAFETY, SHIPPING_APP, SIDEBAR_LAYOUT, TRACKING, featurePackage, masterdataSeed, shippingPackage, withRequires,
} from '../../../../test/delivery/featurePackage.js';
import { unitFeatureOf } from '../../features/deliveryUnits.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import type { ServiceConfiguration } from './appConfigurationGroups.js';
import type { IConfigurationRename } from './migrationRenames.js';
import { validateAppConfigurations, type IValidateAppConfigurationsOptions } from './validateAppConfigurations.js';

/**
 * @file Specs of validateAppConfigurations per unit, on the delivery harness with the versioned
 * feature package and the masterdata seed. The validation gets the
 * selected documents of a run and the whole package. The role of every document (owner or dock)
 * comes from the unit model of the whole package, so a dock-shaped document is never built through
 * the schema of its type. A dock into an own object is checked against the owner in the selection,
 * merged over the copy this instance has, then against that copy alone. When neither is there and
 * the object belongs to a feature that is off, the line names that feature. A foreign dock and a
 * translation carry `feature` as the marker of their unit. The structural problems of the whole
 * package are named whatever is selected, two features that replace each other's entries of one
 * object among them. The owners of a feature that is off are built through their schema too, unless
 * they point at a hid nobody knows. The hids in `requires` of a bundle yml or a feature yml are
 * requirements, not references: they are never an unknown reference, and never keep an owner of a
 * feature that is off from its build. Refused as well: one name under two hids in the package
 * (translations aside), a name this instance holds under another hid, and a hid this instance holds
 * under another name or in another bundle (a feature yml included). The renames of the run
 * (option `renames`) only free: a hid a rename gives the delivered name passes, and a name a rename
 * moves away is free.
 */

/** A version 1 of the package, built anew. */
const v1 = (): Array<ServiceConfiguration> => featurePackage('v1').configurations;

/** The documents of a package that a run of the core and these features delivers, in package order. */
function selectionOf(configurations: ReadonlyArray<ServiceConfiguration>, on: ReadonlyArray<string>): Array<ServiceConfiguration> {
    return configurations.filter((document) => {
        const feature = unitFeatureOf(document);
        return feature === undefined || on.includes(feature);
    });
}

/** A placement of a field into a slot of the sidebar layout. */
function slot(slotId: string, field: string): Record<string, unknown> {
    return { slotId, element: { field: { fieldReference: field } } };
}

/** The document of the package with this hid in this unit (undefined for the core). */
function documentOf(configurations: ReadonlyArray<ServiceConfiguration>, hid: string, feature?: string): ServiceConfiguration {
    const found = configurations.find((document) => document._hid === hid && unitFeatureOf(document) === feature);
    if (!found) {
        throw new Error(`no ${hid} of ${feature ?? 'the core'}`);
    }
    return found;
}

/** The line of a value that is no hid of a feature, as the writers say it (keyRules.featureKeyUpdateOf). */
function noFeatureHid(document: string, shown: string): string {
    return `${document}: feature ${shown} is not the hid of a feature: it holds "Feature." and 24 lower-case hex digits, or null for a document of the core of its bundle`;
}

/** The line of a document whose hid this instance holds as another document. */
function heldAs(document: string, hid: string, type: string, name: string, bundle: string): string {
    return `${document}: ${hid} is ${type} "${name}" of bundle ${bundle} on this instance — a delivery never renames or moves a document`;
}

describe('validateAppConfigurations per unit', () => {
    const tree = useDeliveryTree('validate-units');

    beforeEach(async () => {
        await tree.seed(masterdataSeed());
    });

    /** What the validation of a selection says, with the whole package it is a selection of. */
    function problemsOf(selected: Array<ServiceConfiguration>, whole?: ReadonlyArray<ServiceConfiguration>): Promise<Array<string>> {
        return tree.validate(selected, SAFETY, whole);
    }

    /** What the validation of a selection says, asked with these options. */
    async function linesOf(selected: Array<ServiceConfiguration>, options: IValidateAppConfigurationsOptions): Promise<Array<string>> {
        try {
            await validateAppConfigurations(selected, SAFETY, options);
            return [];
        } catch (e) {
            return (e instanceof Error ? e.message : String(e)).split('\n- ').slice(1);
        }
    }

    /** Documents of this instance, written into the tree as yml files. */
    async function onInstance(documents: Record<string, Record<string, unknown>>): Promise<void> {
        await tree.seed(Object.fromEntries(Object.entries(documents).map(([path, document]) => [path, yaml.dump(document)])));
    }

    describe('the roles come from the unit model of the whole package', () => {
        it('validates v1 whole, and every selection of its units, on the masterdata seed', async () => {
            const whole = v1();
            expect(await problemsOf(whole)).toEqual([]);
            for (const on of [[], [TRACKING], [TRACKING, BILLING]]) {
                expect({ on, problems: await problemsOf(selectionOf(whole, on), whole) }).toEqual({ on, problems: [] });
            }
        });

        // The core owns a form, tracking places its field into it. On a fresh instance the
        // package creates the form in this very run.
        it('accepts a core form and the dock of a selected feature into it, on an instance that has neither yet', async () => {
            const form = fixtureHid('Form', 'form');
            const whole = [
                ...v1(),
                { _hid: form, type: 'form', bundle: SAFETY, name: 'orderForm', label: 'Order', entity: HIDS.order, layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('left', HIDS.note)] }] },
                { _hid: form, type: 'form', bundle: SAFETY, feature: TRACKING, name: 'orderForm', layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('right', HIDS.trackingCode)] }] },
            ];

            expect(await problemsOf(selectionOf(whole, [TRACKING]), whole)).toEqual([]);
            expect(await problemsOf(selectionOf(whole, []), whole)).toEqual([]);
        });

        it('never builds a dock-shaped document through the schema of its type', async () => {
            const problems = await problemsOf(v1());

            expect(problems.filter((problem) => problem.includes('is required for field [label]'))).toEqual([]);
        });

        it('takes the role from the whole package also when the selection holds a dock without its owner', async () => {
            // Billing's placement into tracking's form is the only document of that hid in this
            // selection. Without the whole package it would look like the form itself.
            const problems = await problemsOf(selectionOf(v1(), [BILLING]), v1());

            expect(problems.filter((problem) => problem.includes('is required for field [label]'))).toEqual([]);
        });
    });

    describe('a dock into an own object', () => {
        // Billing's yml requires tracking: that hid is a requirement, not an unknown reference.
        it('refuses a dock into an object of a feature that is off and not on this instance, naming that feature', async () => {
            const whole = v1();

            expect(await problemsOf(selectionOf(whole, [BILLING]), whole)).toEqual([
                'form "trackingForm": its object belongs to feature "tracking", which this run does not deliver and this instance does not have — select "tracking" too',
            ]);
        });

        // The package's owner comes first, then the copy of this instance: so a dock into an
        // object that lies on the instance is checked against it, and is no "select too".
        it('checks it against the copy this instance has when the owner is not selected', async () => {
            await tree.deliver(selectionOf(v1(), [TRACKING]), FEATURE_APP);

            expect(await problemsOf(selectionOf(v1(), [BILLING]), v1())).toEqual([]);
        });

        it('checks it against the owner in the package merged over the installed copy: a key the instance holds stays taken', async () => {
            await onInstance({
                'safety/entities/order.entity.yml': { _hid: HIDS.order, type: 'entity', bundle: SAFETY, name: 'order', label: 'Order', fields: { note: HIDS.note, trackingCode: HIDS.title } },
            });

            expect(await problemsOf(selectionOf(v1(), [TRACKING]), v1())).toEqual([
                `entity "order": key "trackingCode" already holds ${HIDS.title} — a dock never re-points a field somebody else docked. Dock it under a key of its own`,
            ]);
        });

        it('names a type without lists in an own bundle in its own words', async () => {
            const whole = [...v1(), { _hid: HIDS.trackingMenu, type: 'menu', bundle: SAFETY, feature: BILLING, name: 'tracking' }];

            expect(await problemsOf(whole, whole)).toEqual([
                'menu "tracking": a menu has no list to add to, so only its owner unit delivers it — another unit cannot dock into it',
            ]);
        });
    });

    describe('the unit marker', () => {
        it('accepts a foreign dock that names a feature of its app, and refuses one that names no feature the app delivers', async () => {
            expect(await problemsOf(selectionOf(v1(), [TRACKING]), v1())).toEqual([]);

            const unknown = fixtureHid('Feature', 'featureNamesake');
            const naming = (value: unknown): Array<ServiceConfiguration> => v1().map((document) => (document._hid === HIDS.product ? { ...document, feature: value } : document));
            expect(await problemsOf(naming(unknown), naming(unknown))).toEqual([
                `entity "product": feature ${unknown} is no feature this app delivers — a dock names the feature of its own app it belongs to`,
                `entity "product" points at 1 unknown reference(s): ${unknown}`,
            ]);
            expect(await problemsOf(naming('tracking'), naming('tracking'))).toEqual([noFeatureHid('entity "product"', '"tracking"')]);
            // null and "" name the core of the manifest bundle.
            expect(await problemsOf(naming(null), naming(null))).toEqual([]);
        });

        it('refuses a foreign dock of a feature whose yml the package ships marked deleted', async () => {
            const whole = v1().map((document) => {
                if (document._hid === BILLING) {
                    return { ...document, deleted: true };
                }
                return document._hid === HIDS.product ? { ...document, feature: BILLING } : document;
            });

            const problems = await problemsOf(whole, whole);

            expect(problems.filter((problem) => problem.startsWith('entity "product"'))).toEqual([
                `entity "product": feature ${BILLING} is marked deleted — a document belongs to a feature that is delivered or installed`,
            ]);
        });

        it('accepts the marker on a translation of a delivered feature, and holds it to the rule of the key', async () => {
            const naming = (value: unknown): Array<ServiceConfiguration> => v1().map((document) => (document._hid === HIDS.billingTranslation ? { ...document, feature: value } : document));

            expect(await problemsOf(naming(BILLING), naming(BILLING))).toEqual([]);
            expect(await problemsOf(naming('billing'), naming('billing'))).toEqual([noFeatureHid('translation "de"', '"billing"')]);
        });
    });

    describe('the structural checks of the whole package', () => {
        it('refuses the same hid twice in one unit, and names a feature unit', async () => {
            const whole = [...v1(), { ...documentOf(v1(), HIDS.trackingMenu, TRACKING) }];

            expect(await problemsOf(whole, whole)).toEqual([
                `menu "tracking" is delivered twice by feature "tracking" (${HIDS.trackingMenu}) — one of its files is a stray copy`,
            ]);
        });

        // Two features dock one item with two values. Delivered, the last one wins, and every later run would be stuck.
        it('refuses two features that dock one enumeration item with two values, before the first write', async () => {
            const status = 'Field__enumeration.6b0ec621e3b181b81cc24d62';
            const whole = [
                ...v1(),
                { _hid: status, type: 'field', bundle: SAFETY, fieldType: 'enumeration', name: 'status', label: 'Status', items: { open: { label: 'Open' } } },
                { _hid: status, type: 'field', bundle: SAFETY, feature: TRACKING, name: 'status', items: { shipped: { label: 'Shipped' } } },
                { _hid: status, type: 'field', bundle: SAFETY, feature: BILLING, name: 'status', items: { shipped: { label: 'Invoiced' } } },
            ];
            const line = `field "status": feature "tracking" adds an entry of items that feature "billing" replaces (${status}) — each unit adds entries of its own`;

            expect(await problemsOf(selectionOf(whole, [TRACKING, BILLING]), whole)).toEqual([line]);
            expect(await problemsOf(selectionOf(whole, [TRACKING]), whole)).toEqual([line]);
        });

        it('names them whatever is selected', async () => {
            // A core dock into tracking's form, with tracking off.
            const whole = [...v1(), { _hid: HIDS.trackingForm, type: 'form', bundle: SAFETY, name: 'trackingForm', layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('top', HIDS.note)] }] }];

            expect(await problemsOf(selectionOf(whole, []), whole)).toEqual(expect.arrayContaining([
                `form "trackingForm": the core of "safety" docks into feature "tracking", which owns it (${HIDS.trackingForm}) — the core never builds on a feature of its bundle`,
            ]));
        });
    });

    // The owners of a feature that is off are built through their schema too.
    describe('the owners of a feature that is off', () => {
        const widgetType = 'FieldWidgetType.6b0ed2177af0baff868d1b9f';
        const widget = 'FieldWidget.6b0ed218a3c8a0ebce8ee04c';
        /** A widget of billing on the system description field, of a widget type. */
        const billingWidget = (type: string): ServiceConfiguration => ({
            _hid: widget, type: 'fieldWidget', bundle: SAFETY, feature: BILLING, name: 'invoiceWidget', label: 'Invoice widget',
            widgetType: type, forField: SystemConfigurationService.getInstance().getHid('field', 'system', 'description'),
        });

        it('refuses a broken owner of an off feature, naming the feature, and once when it is selected', async () => {
            const whole = v1().map((document) => (document._hid === HIDS.billingMenu ? { ...documentOf(v1(), HIDS.billingMenu, BILLING), label: undefined } : document));

            expect(await problemsOf(selectionOf(whole, [TRACKING]), whole)).toEqual([
                'menu "billing" of feature "billing" (not selected): "value" is required for field [label] in schema Menu',
            ]);
            expect(await problemsOf(selectionOf(whole, [TRACKING, BILLING]), whole)).toEqual([
                'menu "billing": "value" is required for field [label] in schema Menu',
            ]);
        });

        it('builds an off widget against a widget type the package ships, which is pending though it points at an app nobody knows', async () => {
            const whole = [
                ...v1(),
                {
                    _hid: widgetType, type: 'fieldWidgetType', bundle: SAFETY, feature: BILLING, name: 'invoiceInput', label: 'Invoice input',
                    widgetType: 'input', forFieldsOf: 'Field__string', source: { app: 'App.6b0ec622397c0e7be14fa581', entry: 'widgets/invoice.js', export: 'invoice' },
                },
                billingWidget(widgetType),
            ];

            expect(await problemsOf(selectionOf(whole, [TRACKING]), whole)).toEqual([]);
        });

        it('leaves an off widget of a widget type nobody knows to the run that selects it', async () => {
            const unknownType = 'FieldWidgetType.6b0ed218af159263d3dc8618';
            const whole = [...v1(), billingWidget(unknownType)];

            expect(await problemsOf(selectionOf(whole, [TRACKING]), whole)).toEqual([]);
            expect(await problemsOf(selectionOf(whole, [TRACKING, BILLING]), whole)).toEqual(expect.arrayContaining([
                `fieldWidget "invoiceWidget" points at 1 unknown reference(s): ${unknownType}`,
            ]));
        });
    });

    // What `requires` names is a requirement, not a reference (features/requirementResolution resolves it).
    describe('the requires of a bundle yml and a feature yml', () => {
        it('names no unknown reference for a bundle the core requires and this instance does not have', async () => {
            const whole = withRequires(v1(), SAFETY, [{ bundle: WAREHOUSE, label: 'Warehouse' }, { bundle: MASTERDATA, label: 'Masterdata' }]);

            expect(await problemsOf(whole)).toEqual([]);
            expect(await problemsOf(selectionOf(whole, []), whole)).toEqual([]);
        });

        it('names no unknown reference for a feature a selected feature requires', async () => {
            const whole = withRequires(v1(), TRACKING, [{ bundle: MASTERDATA, label: 'Masterdata' }, { bundle: WAREHOUSE, feature: BILLING }]);

            expect(await problemsOf(selectionOf(whole, [TRACKING, BILLING]), whole)).toEqual([]);
        });

        // The owners of a feature that is off are built when every hid they point at is known.
        // A hid in their requires does not count.
        it('builds the yml of an off feature whose only unknown hid sits in its requires, and names its error', async () => {
            const broken = withRequires(v1(), BILLING, [{ bundle: SAFETY, feature: TRACKING, label: 'Tracking' }, { bundle: WAREHOUSE, label: 'Warehouse' }])
                .map((document) => (document._hid === BILLING ? { ...document, enabledByDefault: 'sometimes' } : document));

            expect(await problemsOf(selectionOf(broken, [TRACKING]), broken)).toEqual([
                'feature "billing" of feature "billing" (not selected): "value" must be a boolean for field [enabledByDefault] in schema Feature -- Wrong value: sometimes',
            ]);
        });
    });

    describe('one name, one hid', () => {
        const otherMenu = fixtureHid('Menu', 'menu');
        const orders = (feature: string): ServiceConfiguration => ({
            _hid: otherMenu, type: 'menu', bundle: SAFETY, feature, name: 'orders', label: 'Orders again',
            action: { _hid: fixtureHid('Field_block_619f681c87672b759323153f_custom', 'menu'), custom: 'orders' },
        });

        // On the whole package: billing is off, and its menu still may not take the name.
        it('refuses two documents of one type, bundle and name under two hids in the package, of a feature that is off too', async () => {
            const whole = [...v1(), orders(BILLING)];

            expect(await problemsOf(selectionOf(whole, [TRACKING]), whole)).toEqual([
                `menu "orders": menu "orders" of bundle ${SAFETY} is delivered under ${HIDS.ordersMenu} and under ${otherMenu} — a writer finds a document by its name, so one name holds one hid`,
            ]);
        });

        // keyDecisions 13: two translations of one bundle and language may lie under several hids, in one unit too.
        it('lets translations of one bundle and language lie under several hids, in one unit too', async () => {
            const whole = [...v1(), { _hid: fixtureHid('Translation', 'translationEn'), type: 'translation', bundle: SAFETY, language: 'de', strings: { Note: 'Notiz' } }];

            expect(await problemsOf(whole, whole)).toEqual([]);
        });

        it('refuses a document whose name this instance holds under another hid, and leaves translations out', async () => {
            await onInstance({
                'safety/menus/orders.menu.yml': { _hid: otherMenu, type: 'menu', bundle: SAFETY, name: 'orders', label: 'Orders' },
                'safety/translation.safety.de.yml': { _hid: fixtureHid('Translation', 'translationEn'), type: 'translation', bundle: SAFETY, language: 'de', strings: { Note: 'Notiz' } },
            });

            expect(await problemsOf(selectionOf(v1(), [TRACKING]), v1())).toEqual([
                `menu "orders": this instance has menu "orders" of bundle ${SAFETY} under ${otherMenu} — a writer would take over its file and keep that hid`,
            ]);
        });

        it('refuses a document whose hid this instance holds under another name, for every type, a feature included', async () => {
            const renamed = (hid: string, feature: string | undefined, name: string): Record<string, unknown> => {
                const { feature: _feature, ...document } = documentOf(v1(), hid, feature);
                return { ...document, name };
            };
            await onInstance({
                'safety/entities/orderEntity.entity.yml': renamed(HIDS.order, undefined, 'orderEntity'),
                'safety/fields/remark.field.yml': renamed(HIDS.note, undefined, 'remark'),
                'safety/menus/orderList.menu.yml': renamed(HIDS.ordersMenu, undefined, 'orderList'),
                'safety/features/tracing/tracing.feature.yml': renamed(TRACKING, TRACKING, 'tracing'),
                'safety/features/tracing/forms/trackForm.form.yml': renamed(HIDS.trackingForm, TRACKING, 'trackForm'),
            });

            expect(await problemsOf(selectionOf(v1(), [TRACKING]), v1())).toEqual([
                heldAs('entity "order"', HIDS.order, 'entity', 'orderEntity', SAFETY),
                heldAs('field "note"', HIDS.note, 'field', 'remark', SAFETY),
                heldAs('menu "orders"', HIDS.ordersMenu, 'menu', 'orderList', SAFETY),
                heldAs('feature "tracking"', TRACKING, 'feature', 'tracing', SAFETY),
                heldAs('form "trackingForm"', HIDS.trackingForm, 'form', 'trackForm', SAFETY),
            ]);
        });

        // A delivered feature yml whose hid this instance has as a feature of another bundle.
        it('refuses a feature whose hid this instance holds in another bundle', async () => {
            await onInstance({
                'masterdata/features/tracking/tracking.feature.yml': { _hid: TRACKING, type: 'feature', bundle: MASTERDATA, name: 'tracking', label: 'Tracking' },
            });

            const problems = await problemsOf(selectionOf(v1(), [TRACKING]), v1());

            expect(problems.filter((problem) => problem.startsWith('feature "tracking"'))).toEqual([
                heldAs('feature "tracking"', TRACKING, 'feature', 'tracking', MASTERDATA),
            ]);
        });

        it('compares with the instance as the renames of the run leave it: a hid renamed to the delivered name passes, any other stays refused', async () => {
            await onInstance({
                'safety/safety.bundle.yml': { _hid: SAFETY, type: 'bundle', name: 'safety', label: 'Safety net' },
                'safety/entities/orderEntity.entity.yml': { _hid: HIDS.order, type: 'entity', bundle: SAFETY, name: 'orderEntity', label: 'Order', fields: { comment: HIDS.note } },
                'safety/fields/comment.field.yml': { _hid: HIDS.note, type: 'field', bundle: SAFETY, fieldType: 'string', name: 'comment', label: 'Note' },
            });
            const renames: Array<IConfigurationRename> = [
                { action: 'renameEntity', bundle: 'safety', from: 'orderEntity', to: 'order' },
                { action: 'renameField', bundle: 'safety', entity: 'order', from: 'comment', to: 'note' },
            ];
            const heldLines = async (options: IValidateAppConfigurationsOptions): Promise<Array<string>> => (await linesOf(selectionOf(v1(), [TRACKING]), options))
                .filter((line) => line.includes('on this instance'));

            expect(await heldLines({ package: v1(), renames })).toEqual([]);
            expect(await heldLines({ package: v1() })).toEqual([
                heldAs('entity "order"', HIDS.order, 'entity', 'orderEntity', SAFETY),
                heldAs('field "note"', HIDS.note, 'field', 'comment', SAFETY),
            ]);
            // The renames of another bundle leave both where they are.
            expect(await heldLines({ package: v1(), renames: renames.map((rename) => ({ ...rename, bundle: 'masterdata' })) })).toEqual([
                heldAs('entity "order"', HIDS.order, 'entity', 'orderEntity', SAFETY),
                heldAs('field "note"', HIDS.note, 'field', 'comment', SAFETY),
            ]);
            // A rename to another name than the delivered one.
            expect(await heldLines({ package: v1(), renames: [{ action: 'renameEntity', bundle: 'safety', from: 'orderEntity', to: 'orders' }] })).toEqual([
                heldAs('entity "order"', HIDS.order, 'entity', 'orderEntity', SAFETY),
                heldAs('field "note"', HIDS.note, 'field', 'comment', SAFETY),
            ]);
        });

        it('frees a name a rename of the run moves away from the document of another hid', async () => {
            const legacy = fixtureHid('Entity', 'shippingEntity');
            await onInstance({
                'safety/safety.bundle.yml': { _hid: SAFETY, type: 'bundle', name: 'safety', label: 'Safety net' },
                'safety/entities/order.entity.yml': { _hid: legacy, type: 'entity', bundle: SAFETY, name: 'order', label: 'Old order' },
            });
            const namesake = `entity "order": this instance has entity "order" of bundle ${SAFETY} under ${legacy} — a writer would take over its file and keep that hid`;
            const orderLines = async (options: IValidateAppConfigurationsOptions): Promise<Array<string>> => (await linesOf(selectionOf(v1(), [TRACKING]), options))
                .filter((line) => line.startsWith('entity "order"'));

            expect(await orderLines({ package: v1() })).toEqual([namesake]);
            expect(await orderLines({ package: v1(), renames: [{ action: 'renameEntity', bundle: 'safety', from: 'order', to: 'legacyOrder' }] })).toEqual([]);
        });

        it('only frees through the renames: a document held under the delivered name passes, also when a rename moves it away', async () => {
            await onInstance({
                'safety/safety.bundle.yml': { _hid: SAFETY, type: 'bundle', name: 'safety', label: 'Safety net' },
                'safety/entities/order.entity.yml': { _hid: HIDS.order, type: 'entity', bundle: SAFETY, name: 'order', label: 'Order', fields: { note: HIDS.note } },
                'safety/fields/note.field.yml': { _hid: HIDS.note, type: 'field', bundle: SAFETY, fieldType: 'string', name: 'note', label: 'Note' },
            });
            const renames: Array<IConfigurationRename> = [
                { action: 'renameEntity', bundle: 'safety', from: 'order', to: 'purchase' },
                { action: 'renameField', bundle: 'safety', entity: 'purchase', from: 'note', to: 'remark' },
            ];

            expect((await linesOf(selectionOf(v1(), [TRACKING]), { package: v1(), renames })).filter((line) => line.includes('on this instance'))).toEqual([]);
        });

        it('passes a package again on an instance that holds exactly it, with features and without', async () => {
            const selected = selectionOf(v1(), [TRACKING]);
            await tree.deliver(selected, FEATURE_APP);
            expect(await problemsOf(selected, v1())).toEqual([]);

            await tree.deliver(shippingPackage(), SHIPPING_APP);
            expect(await tree.validate(shippingPackage(), SHIPPING_APP.bundle)).toEqual([]);
        });
    });
});
