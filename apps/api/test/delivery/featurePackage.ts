import * as yaml from 'js-yaml';
import type { IAppMigration, IRequirement } from 'herp-types';
import type { IAppFile } from 'herp-types/app';
import type { ServiceConfiguration } from '../../src/system/apps/configuration/appConfigurationGroups.js';
import { ownedBundlesOf } from '../../src/system/features/deliveryUnits.js';
import { FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID, FIXTURE_FEATURE, FIXTURE_FEATURE_HID, fixtureHid } from '../configTree/configTree.js';
import type { TreeFiles } from '../configTree/treeFiles.js';

/**
 * @file The versioned feature package of the delivery specs: an app that delivers the fixture bundle
 * `safety` with a core and features, in three versions, as a list of documents and as the folders
 * of an image. It follows the unit model (deliveryUnits.ts): every document names its delivering unit in the
 * top-level key `feature`. A dock and a translation carry it as a marker only.
 *
 * v1 (app version 1.1.0):
 * - core: the bundle, entity order (field note), field note, menu orders, translation de, and a
 *   migration of 1.1.0;
 * - tracking (FIXTURE_FEATURE, on by default): its feature yml, which requires the core of
 *   masterdata, field trackingCode, menu tracking, form trackingForm, a dock into the core entity
 *   order, a dock into masterdata's product, translation de, and a migration of 1.1.0;
 * - billing (Feature.<featureSibling>, off by default): its feature yml, which requires tracking,
 *   field invoiceNo, menu billing, a dock into tracking's form, translation de, and a migration of
 *   1.1.0.
 * v2 (1.2.0) adds the feature customs (feature yml, field customsCode, menu customs, translation de)
 * and a migration of 1.2.0 for every unit. v3 (1.3.0) ships tracking's menu without `feature`: it
 * moves back to the core. By default only feature ymls carry `requires`: the bundle yml has none,
 * so a package without features made of it (stripFeatures) declares nothing. The option
 * trackingNeedsCustoms adds customs to what tracking requires, and the option safetyNeedsDepot lets
 * the bundle yml require the core of depot, the app of the dependent package (dependentPackage.ts).
 *
 * Besides the package it has the masterdata seed the docks point into, `stripFeatures` and
 * `withoutOwnDocks` to make a package without features of it, `withRequires` and `withoutRequires`
 * to change what a unit declares, and a second app without features (shipping) that docks into
 * masterdata.
 */

/** The three versions of the package. */
export type FixtureVersion = 'v1' | 'v2' | 'v3';

/** The app version of each package version. */
export const FIXTURE_APP_VERSIONS: Readonly<Record<FixtureVersion, string>> = { v1: '1.1.0', v2: '1.2.0', v3: '1.3.0' };

/** What a spec changes in the package it builds. Every option is off by default. */
export interface IFeaturePackageOptions {
    /** Tracking also requires customs. The package ships customs from v2 on, so in v1 it requires a feature the package lacks. */
    trackingNeedsCustoms?: boolean;
    /** The core of safety requires the core of depot, which itself requires the core of safety: a cycle across two apps. */
    safetyNeedsDepot?: boolean;
}

/** A package version as a list and as the folders of an image (`config`, `migrations`). */
export interface IFeaturePackage {
    /** The app version, as its manifest states it. */
    version: string;
    configurations: Array<ServiceConfiguration>;
    migrations: Array<IAppMigration>;
    /** The same package as files: the path below its folder is the file name. */
    folders: { config: Array<IAppFile>; migrations: Array<IAppFile> };
}

/** The system layout every form of the fixture places into (sidebar right: slots top, left, right, bottom). */
export const SIDEBAR_LAYOUT = 'Layout.69bbb7886e7748fad098bdf1';

/** The bundle the package owns, and its units. */
export const SAFETY = FIXTURE_BUNDLE_HID;
export const TRACKING = FIXTURE_FEATURE_HID;
export const BILLING = fixtureHid('Feature', 'featureSibling');
export const CUSTOMS = fixtureHid('Feature', 'featureAdded');

/** The name of every feature of the package, by its hid. */
export const FEATURE_NAMES: Readonly<Record<string, string>> = {
    [TRACKING]: FIXTURE_FEATURE,
    [BILLING]: 'billing',
    [CUSTOMS]: 'customs',
};

/** The app that delivers the package. */
export const FEATURE_APP = { name: 'safety-app', bundle: SAFETY };

/** The bundle of another party the package docks into, and what it holds. */
export const MASTERDATA = fixtureHid('Bundle', 'secondBundle');

/** The bundle of the dependent package (dependentPackage.ts), which the option safetyNeedsDepot requires. */
const DEPOT_BUNDLE = fixtureHid('Bundle', 'depotBundle');

/** Every hid of the package and of the masterdata seed, by a name a spec can read. */
export const HIDS = {
    // core
    order: fixtureHid('Entity', 'entity'),
    note: fixtureHid('Field__string', 'field'),
    ordersMenu: fixtureHid('Menu', 'menuDoc'),
    coreTranslation: fixtureHid('Translation', 'translationDe'),
    // tracking
    trackingCode: fixtureHid('Field__string', 'noteField'),
    trackingMenu: fixtureHid('Menu', 'menuSibling'),
    trackingForm: fixtureHid('Form', 'formDoc'),
    trackingTranslation: fixtureHid('Translation', 'anyDoc'),
    // billing
    invoiceNo: fixtureHid('Field__string', 'widthField'),
    billingMenu: fixtureHid('Menu', 'neighbourMenu'),
    billingTranslation: fixtureHid('Translation', 'anySibling'),
    // customs (v2 on)
    customsCode: fixtureHid('Field__string', 'featureAddedField'),
    customsMenu: fixtureHid('Menu', 'featureAddedMenu'),
    customsTranslation: fixtureHid('Translation', 'featureAddedTranslation'),
    // masterdata
    product: fixtureHid('Entity', 'secondEntity'),
    title: fixtureHid('Field__string', 'foreignField'),
    productForm: fixtureHid('Form', 'secondForm'),
} as const;

/** The action block of a menu: its hid takes the hex of its menu. */
function menuAction(menu: 'menuDoc' | 'menuSibling' | 'neighbourMenu' | 'featureAddedMenu', custom: string): Record<string, unknown> {
    return { _hid: fixtureHid('Field_block_619f681c87672b759323153f_custom', menu), custom };
}

/** A placement of a field into a slot of the sidebar layout. */
function slot(slotId: string, field: string): Record<string, unknown> {
    return { slotId, element: { field: { fieldReference: field } } };
}

/** The key `feature` of a unit, right after `bundle` as the writers put it. Nothing for the core. */
function unitKey(feature: string | undefined): Record<string, string> {
    return feature === undefined ? {} : { feature };
}

/** One document of the package with the file it lies in. */
interface IPackagedDocument {
    file: string;
    document: ServiceConfiguration;
}

/** A document of the own bundle: `_hid`, `type`, `bundle`, then the unit key, then the rest. */
function own(file: string, hid: string, type: string, feature: string | undefined, rest: Record<string, unknown>): IPackagedDocument {
    return { file, document: { _hid: hid, type, bundle: SAFETY, ...unitKey(feature), ...rest } };
}

/**
 * What tracking needs: the core of masterdata, whose product it docks into. With
 * `trackingNeedsCustoms` also customs, which the package ships from v2 on.
 */
function trackingRequires(options: IFeaturePackageOptions): Array<IRequirement> {
    return [
        { bundle: MASTERDATA, label: 'Masterdata' },
        ...options.trackingNeedsCustoms === true ? [{ bundle: SAFETY, feature: CUSTOMS, label: 'Customs' }] : [],
    ];
}

function documentsOf(version: FixtureVersion, options: IFeaturePackageOptions): Array<IPackagedDocument> {
    const tracking = 'features/tracking';
    const billing = 'features/billing';
    const customs = 'features/customs';
    // v3 ships tracking's menu without the key, filed where a core menu lies.
    const trackingMenu = version === 'v3'
        ? own('menus/tracking.menu.yml', HIDS.trackingMenu, 'menu', undefined, { name: 'tracking', label: 'Tracking', action: menuAction('menuSibling', 'tracking') })
        : own(`${tracking}/menus/tracking.menu.yml`, HIDS.trackingMenu, 'menu', TRACKING, { name: 'tracking', label: 'Tracking', action: menuAction('menuSibling', 'tracking') });

    return [
        {
            file: `${FIXTURE_BUNDLE}.bundle.yml`,
            document: {
                _hid: SAFETY, type: 'bundle', name: FIXTURE_BUNDLE, label: 'Safety net',
                ...options.safetyNeedsDepot === true ? { requires: [{ bundle: DEPOT_BUNDLE, label: 'Depot' }] } : {},
            },
        },
        // The core.
        own('entities/order.entity.yml', HIDS.order, 'entity', undefined, { name: 'order', label: 'Order', fields: { note: HIDS.note } }),
        own('fields/note.field.yml', HIDS.note, 'field', undefined, { fieldType: 'string', name: 'note', label: 'Note' }),
        own('menus/orders.menu.yml', HIDS.ordersMenu, 'menu', undefined, { name: 'orders', label: 'Orders', action: menuAction('menuDoc', 'orders') }),
        own(`translation.${FIXTURE_BUNDLE}.de.yml`, HIDS.coreTranslation, 'translation', undefined, { language: 'de', strings: { Orders: 'Aufträge' } }),
        // tracking: on by default.
        own(`${tracking}/${FIXTURE_FEATURE}.feature.yml`, TRACKING, 'feature', undefined, {
            name: FIXTURE_FEATURE, label: 'Tracking', enabledByDefault: true, requires: trackingRequires(options),
        }),
        own(`${tracking}/fields/trackingCode.field.yml`, HIDS.trackingCode, 'field', TRACKING, { fieldType: 'string', name: 'trackingCode', label: 'Tracking code' }),
        trackingMenu,
        own(`${tracking}/forms/trackingForm.form.yml`, HIDS.trackingForm, 'form', TRACKING, {
            name: 'trackingForm', label: 'Tracking', entity: HIDS.order, layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('left', HIDS.trackingCode)] }],
        }),
        // A dock into the own core: the hid of the core entity, only identity and the field it adds.
        own(`${tracking}/docks/order.entity.yml`, HIDS.order, 'entity', TRACKING, { name: 'order', fields: { trackingCode: HIDS.trackingCode } }),
        // A dock into a bundle of another party. Its key names tracking, never anything of masterdata.
        {
            file: `${tracking}/docks/masterdata/product.entity.yml`,
            document: { _hid: HIDS.product, type: 'entity', bundle: MASTERDATA, feature: TRACKING, name: 'product', fields: { trackingCode: HIDS.trackingCode } },
        },
        own(`${tracking}/translation.${FIXTURE_BUNDLE}.de.yml`, HIDS.trackingTranslation, 'translation', TRACKING, { language: 'de', strings: { Tracking: 'Sendungsverfolgung' } }),
        // billing: off by default.
        own(`${billing}/billing.feature.yml`, BILLING, 'feature', undefined, {
            name: 'billing', label: 'Billing', requires: [{ bundle: SAFETY, feature: TRACKING, label: 'Tracking' }],
        }),
        own(`${billing}/fields/invoiceNo.field.yml`, HIDS.invoiceNo, 'field', BILLING, { fieldType: 'string', name: 'invoiceNo', label: 'Invoice number' }),
        own(`${billing}/menus/billing.menu.yml`, HIDS.billingMenu, 'menu', BILLING, { name: 'billing', label: 'Billing', action: menuAction('neighbourMenu', 'billing') }),
        // A dock of one feature into another: a placement into tracking's form.
        own(`${billing}/docks/trackingForm.form.yml`, HIDS.trackingForm, 'form', BILLING, {
            name: 'trackingForm', layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('right', HIDS.invoiceNo)] }],
        }),
        own(`${billing}/translation.${FIXTURE_BUNDLE}.de.yml`, HIDS.billingTranslation, 'translation', BILLING, { language: 'de', strings: { Billing: 'Abrechnung' } }),
        // customs: added by v2, off by default.
        ...version === 'v1' ? [] : [
            own(`${customs}/customs.feature.yml`, CUSTOMS, 'feature', undefined, { name: 'customs', label: 'Customs' }),
            own(`${customs}/fields/customsCode.field.yml`, HIDS.customsCode, 'field', CUSTOMS, { fieldType: 'string', name: 'customsCode', label: 'Customs code' }),
            own(`${customs}/menus/customs.menu.yml`, HIDS.customsMenu, 'menu', CUSTOMS, { name: 'customs', label: 'Customs', action: menuAction('featureAddedMenu', 'customs') }),
            own(`${customs}/translation.${FIXTURE_BUNDLE}.de.yml`, HIDS.customsTranslation, 'translation', CUSTOMS, { language: 'de', strings: { Customs: 'Zoll' } }),
        ],
    ];
}

/** A migration of a unit: it sets a default for the field of that unit on the entity order. */
function migration(version: string, unit: string, field: string, feature?: string): IAppMigration {
    return {
        bundle: FIXTURE_BUNDLE,
        version,
        label: `${unit} ${version}`,
        operations: [{ action: 'setDefault', params: { entity: 'order', bundle: FIXTURE_BUNDLE, name: field, default: '-' } }],
        ...feature === undefined ? {} : { feature },
    };
}

/** The migrations of a version with their file names, in file name order. */
function migrationsOf(version: FixtureVersion): Array<{ file: string; migration: IAppMigration }> {
    const first = [
        { file: '0001__core.migration.yml', migration: migration('1.1.0', 'core', 'note') },
        { file: '0002__tracking.migration.yml', migration: migration('1.1.0', FIXTURE_FEATURE, 'trackingCode', TRACKING) },
        { file: '0003__billing.migration.yml', migration: migration('1.1.0', 'billing', 'invoiceNo', BILLING) },
    ];
    if (version === 'v1') {
        return first;
    }
    return [
        ...first,
        { file: '0004__core.migration.yml', migration: migration('1.2.0', 'core', 'note') },
        { file: '0005__tracking.migration.yml', migration: migration('1.2.0', FIXTURE_FEATURE, 'trackingCode', TRACKING) },
        { file: '0006__billing.migration.yml', migration: migration('1.2.0', 'billing', 'invoiceNo', BILLING) },
        { file: '0007__customs.migration.yml', migration: migration('1.2.0', 'customs', 'customsCode', CUSTOMS) },
    ];
}

/**
 * A version of the package. Every call builds it anew, so a spec may change what it gets. The
 * options change what a unit requires, in the list and in the folders alike.
 */
export function featurePackage(version: FixtureVersion, options: IFeaturePackageOptions = {}): IFeaturePackage {
    const documents = documentsOf(version, options);
    const migrations = migrationsOf(version);
    return {
        version: FIXTURE_APP_VERSIONS[version],
        configurations: documents.map(({ document }) => document),
        migrations: migrations.map((entry) => entry.migration),
        folders: {
            config: documents.map(({ file, document }) => ({ name: file, content: yaml.dump(document) })),
            migrations: migrations.map(({ file, migration: shipped }) => ({ name: file, content: yaml.dump(shipped) })),
        },
    };
}

/**
 * The package as a package without features: the feature ymls left out, and the key `feature` taken
 * off every document. Only the top-level key: an inner key of the same name is the document's own.
 */
export function stripFeatures(configurations: ReadonlyArray<ServiceConfiguration>): Array<ServiceConfiguration> {
    return configurations
        .filter((configuration) => configuration.type !== 'feature')
        .map((configuration) => {
            const { feature: _feature, ...rest } = configuration;
            return rest as ServiceConfiguration;
        });
}

/** Whether a document is the yml of a unit: a bundle yml (its core) or a feature yml. */
function isUnitYml(configuration: ServiceConfiguration): boolean {
    return configuration.type === 'bundle' || configuration.type === 'feature';
}

/**
 * The package with the `requires` of one unit set to `requires`: the bundle yml for a Bundle hid,
 * the feature yml for a Feature hid. Only that document is a new object; the package handed in
 * stays as it was. Throws when the package has no yml of that unit.
 */
export function withRequires(configurations: ReadonlyArray<ServiceConfiguration>, unitHid: string, requires: ReadonlyArray<IRequirement>): Array<ServiceConfiguration> {
    if (!configurations.some((configuration) => configuration._hid === unitHid && isUnitYml(configuration))) {
        throw new Error(`withRequires: the package has no bundle or feature yml ${unitHid}`);
    }
    return configurations.map((configuration) => (
        configuration._hid === unitHid && isUnitYml(configuration) ? { ...configuration, requires: requires.map((entry) => ({ ...entry })) } : configuration
    ));
}

/** The package with the key `requires` taken off every bundle and feature yml. Nothing else changes. */
export function withoutRequires(configurations: ReadonlyArray<ServiceConfiguration>): Array<ServiceConfiguration> {
    return configurations.map((configuration) => {
        if (!isUnitYml(configuration) || !('requires' in configuration)) {
            return configuration;
        }
        const { requires: _requires, ...rest } = configuration;
        return rest as ServiceConfiguration;
    });
}

/**
 * The package without its docks into own objects: every document of an own bundle whose hid an
 * earlier document of the package already has. Without features such a document is no dock but a
 * second copy, so a package without features never ships one.
 */
export function withoutOwnDocks(configurations: ReadonlyArray<ServiceConfiguration>, ownBundle: string): Array<ServiceConfiguration> {
    const owned = ownedBundlesOf(configurations, ownBundle);
    const seen = new Set<string>();
    return configurations.filter((configuration) => {
        const hid = String(configuration._hid);
        const isOwn = configuration.type === 'bundle' || owned.has(String(configuration.bundle));
        if (isOwn && seen.has(hid)) {
            return false;
        }
        seen.add(hid);
        return true;
    });
}

/**
 * The masterdata bundle as another app delivered it: the bundle, entity product (field title),
 * field title and form productForm. Seed it before a delivery docks into it.
 */
export function masterdataSeed(): TreeFiles {
    return {
        'masterdata/masterdata.bundle.yml': yaml.dump({ _hid: MASTERDATA, type: 'bundle', name: 'masterdata', label: 'Masterdata' }),
        'masterdata/entities/product.entity.yml': yaml.dump({ _hid: HIDS.product, type: 'entity', bundle: MASTERDATA, name: 'product', label: 'Product', fields: { title: HIDS.title } }),
        'masterdata/fields/title.field.yml': yaml.dump({ _hid: HIDS.title, type: 'field', bundle: MASTERDATA, fieldType: 'string', name: 'title', label: 'Title' }),
        'masterdata/forms/productForm.form.yml': yaml.dump({
            _hid: HIDS.productForm, type: 'form', bundle: MASTERDATA, name: 'productForm', label: 'Product', entity: HIDS.product,
            layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('top', HIDS.title)] }],
        }),
    };
}

/** A second app, without features: the shipping package of appConfigurationChanges.spec. */
export const SHIPPING_BUNDLE = fixtureHid('Bundle', 'shippingBundle');
export const SHIPPING_APP = { name: 'shipping-app', bundle: SHIPPING_BUNDLE };
export const SHIPPING_HIDS = {
    carrier: fixtureHid('Entity', 'shippingEntity'),
    name: fixtureHid('Field__string', 'shippingField'),
    carrierForm: fixtureHid('Form', 'shippingForm'),
} as const;

/**
 * What the shipping app delivers: its docks into masterdata (the field name into product, and a
 * placement of it into productForm), then its bundle, entity carrier, field name and form
 * carrierForm. The docks come first in the package on purpose: only the sort that puts the own
 * groups first applies them after the field they place.
 */
export function shippingPackage(): Array<ServiceConfiguration> {
    return [
        { _hid: HIDS.product, type: 'entity', bundle: MASTERDATA, name: 'product', fields: { carrier: SHIPPING_HIDS.name } },
        { _hid: HIDS.productForm, type: 'form', bundle: MASTERDATA, name: 'productForm', layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('right', SHIPPING_HIDS.name)] }] },
        { _hid: SHIPPING_BUNDLE, type: 'bundle', name: 'shipping', label: 'Shipping' },
        { _hid: SHIPPING_HIDS.carrier, type: 'entity', bundle: SHIPPING_BUNDLE, name: 'carrier', label: 'Carrier', fields: { name: SHIPPING_HIDS.name } },
        { _hid: SHIPPING_HIDS.name, type: 'field', bundle: SHIPPING_BUNDLE, name: 'name', fieldType: 'string', label: 'Name' },
        {
            _hid: SHIPPING_HIDS.carrierForm, type: 'form', bundle: SHIPPING_BUNDLE, name: 'carrierForm', label: 'Carrier', entity: SHIPPING_HIDS.carrier,
            layouts: [{ layout: SIDEBAR_LAYOUT, slots: [slot('left', SHIPPING_HIDS.name)] }],
        },
    ];
}
