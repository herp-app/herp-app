import * as yaml from 'js-yaml';
import type { IAppMigration, IRequirement } from 'herp-types';
import type { ServiceConfiguration } from '../../src/system/apps/configuration/appConfigurationGroups.js';
import { fixtureHid, type FixtureHexName } from '../configTree/configTree.js';
import type { TreeFiles } from '../configTree/treeFiles.js';
import type { IDeliveringApp } from './deliveryHarness.js';
import { BILLING, CUSTOMS, HIDS, MASTERDATA, SAFETY, SIDEBAR_LAYOUT, type IFeaturePackage } from './featurePackage.js';

/**
 * @file The dependent package: a second app, depot, that builds on the safety app of
 * the versioned feature package (featurePackage.ts). Its documents name their unit in the key
 * `feature`, like those of the feature package, and every unit states in `requires` what it needs.
 *
 * a1 (app version 1.0.0):
 * - core: the bundle depot, which requires the core of safety; entity shipment (field shipmentNo),
 *   field shipmentNo, form shipmentForm (it places shipmentNo and safety's note), menu depot below
 *   safety's menu orders, translation de, a dock of shipmentNo into safety's entity order, and a
 *   migration of 1.0.0 that sets a default for shipmentNo;
 * - invoicing, first of the features in package order: its feature yml, which requires billing of
 *   safety and ledger of depot, form invoicingForm (on shipment, it places billing's invoiceNo and
 *   ledger's ledgerNo) and menu invoicing;
 * - ledger, after invoicing: its feature yml, field ledgerNo and a dock of it into shipment;
 * - customsDesk: its feature yml, which requires customs of safety, and menu customsDesk.
 * No feature is on by default.
 * a2 (1.1.0) lets ledger require billing too, adds an entity ledger owns, ledgerEntry, that holds
 * ledgerNo and billing's invoiceNo, and adds a migration of ledger that sets a default for invoiceNo
 * on it. A dock places only what its own app delivers, so billing's field never goes into ledger's
 * dock into shipment.
 *
 * The variants each change one thing, for the refusal rows: withCycle (ledger requires invoicing),
 * withCoreIntoOwnFeature (the core menu hangs below invoicing's menu), withForeignReach (the core
 * form places masterdata's title), withMissingBundle (the core requires a bundle no instance has),
 * withAppLessFeature (invoicing requires and places a feature of masterdata that no app delivers)
 * and withCoreMigrationIntoFeature (a core migration sets a default for ledger's field).
 *
 * The yard package (yardPackage) is a third app with a bundle of its own: its feature gate
 * requires billing of safety, so a unit that needs gate needs billing through it. With the option
 * gateMenu, gate ships a menu below billing's menu.
 */

/** The two versions of the package. */
export type DependentVersion = 'a1' | 'a2';

/** The app version of each package version. */
export const DEPENDENT_APP_VERSIONS: Readonly<Record<DependentVersion, string>> = { a1: '1.0.0', a2: '1.1.0' };

/** The variants of the package, each for one refusal. */
export const DEPENDENT_VARIANTS = [
    'withCycle',
    'withCoreIntoOwnFeature',
    'withForeignReach',
    'withMissingBundle',
    'withAppLessFeature',
    'withCoreMigrationIntoFeature',
] as const;

export type DependentVariant = typeof DEPENDENT_VARIANTS[number];

/** The bundle the package owns, and its units. */
export const DEPOT = fixtureHid('Bundle', 'depotBundle');
export const INVOICING = fixtureHid('Feature', 'invoicingFeature');
export const LEDGER = fixtureHid('Feature', 'ledgerFeature');
export const CUSTOMS_DESK = fixtureHid('Feature', 'customsDeskFeature');

/** The name of every feature of the package, by its hid. */
export const DEPOT_FEATURE_NAMES: Readonly<Record<string, string>> = {
    [INVOICING]: 'invoicing',
    [LEDGER]: 'ledger',
    [CUSTOMS_DESK]: 'customsDesk',
};

/** The hid of the app that delivers the package. */
export const DEPOT_APP_HID = fixtureHid('App', 'depotApp');

/** The app that delivers the package, at function level. */
export const DEPOT_APP: IDeliveringApp = { name: 'depot-app', bundle: DEPOT };

/** Every hid of the package, by a name a spec can read. */
export const DEPOT_HIDS = {
    // core
    shipment: fixtureHid('Entity', 'depotEntity'),
    shipmentNo: fixtureHid('Field__string', 'depotField'),
    shipmentForm: fixtureHid('Form', 'depotForm'),
    depotMenu: fixtureHid('Menu', 'depotMenu'),
    coreTranslation: fixtureHid('Translation', 'depotTranslation'),
    // invoicing
    invoicingForm: fixtureHid('Form', 'invoicingForm'),
    invoicingMenu: fixtureHid('Menu', 'invoicingMenu'),
    // ledger
    ledgerNo: fixtureHid('Field__string', 'ledgerField'),
    ledgerEntry: fixtureHid('Entity', 'ledgerEntity'),
    // customsDesk
    customsDeskMenu: fixtureHid('Menu', 'customsDeskMenu'),
} as const;

/** A bundle no instance has: the warehouse. */
export const WAREHOUSE = fixtureHid('Bundle', 'missingBundle');

/** A feature of masterdata that no app delivers (catalog), and its field. */
export const MASTERDATA_FEATURE = fixtureHid('Feature', 'masterdataFeature');
export const MASTERDATA_FEATURE_FIELD = fixtureHid('Field__string', 'masterdataFeatureField');

/** A third app whose manifest names the bundle of the safety app. */
export const SHARER_APP_HID = fixtureHid('App', 'sharerApp');

/** The yard app, its bundle and its feature gate, which requires billing of safety. */
export const YARD = fixtureHid('Bundle', 'yardBundle');
export const GATE = fixtureHid('Feature', 'gateFeature');
export const YARD_APP_HID = fixtureHid('App', 'yardApp');

/** The menu of gate below billing's menu, and its action block (hids from `herp-cli hid`). */
export const GATE_MENU = 'Menu.6b104f3c4f6b4933a5fd5741';
const GATE_MENU_ACTION = 'Field_block_619f681c87672b759323153f_custom.6b104f3d4a4f028aa8943586';

/** How {@link yardPackage} builds the package. */
export interface IYardPackageOptions {
    /** Gate also ships a menu below billing's menu: it builds on what billing brings. */
    gateMenu?: boolean;
}

/**
 * The package of the yard app: its bundle yml, and the yml of its feature gate, which requires
 * billing of safety and delivers no document of its own, unless `gateMenu` gives it a menu below
 * billing's menu.
 */
export function yardPackage(options: IYardPackageOptions = {}): Array<ServiceConfiguration> {
    return [
        { _hid: YARD, type: 'bundle', name: 'yard', label: 'Yard' },
        { _hid: GATE, type: 'feature', bundle: YARD, name: 'gate', label: 'Gate', requires: [{ bundle: SAFETY, feature: BILLING, label: 'Billing' }] },
        ...options.gateMenu === true ? [{
            _hid: GATE_MENU, type: 'menu', bundle: YARD, feature: GATE, name: 'gate', label: 'Gate', parent: HIDS.billingMenu, action: { _hid: GATE_MENU_ACTION, custom: 'gate' },
        }] : [],
    ];
}

/** What the core of depot needs: the core of safety. */
const CORE_REQUIRES: ReadonlyArray<IRequirement> = [{ bundle: SAFETY, label: 'Safety net' }];

/** What invoicing needs: billing of safety and ledger of depot. */
const INVOICING_REQUIRES: ReadonlyArray<IRequirement> = [
    { bundle: SAFETY, feature: BILLING, label: 'Billing' },
    { bundle: DEPOT, feature: LEDGER, label: 'Ledger' },
];

/** What customsDesk needs: customs of safety, which only v2 of safety ships. */
const CUSTOMS_DESK_REQUIRES: ReadonlyArray<IRequirement> = [{ bundle: SAFETY, feature: CUSTOMS, label: 'Customs' }];

/** The action block of a menu, with a hex of its own. */
function menuAction(block: FixtureHexName, custom: string): Record<string, unknown> {
    return { _hid: fixtureHid('Field_block_619f681c87672b759323153f_custom', block), custom };
}

/** A placement of a field into a slot of the sidebar layout. */
function slot(slotId: string, field: string): Record<string, unknown> {
    return { slotId, element: { field: { fieldReference: field } } };
}

/** A list of requirements as a document states it, each entry its own object. */
function requiresList(...lists: ReadonlyArray<ReadonlyArray<IRequirement>>): Array<IRequirement> {
    return lists.flat().map((entry) => ({ ...entry }));
}

/** One document of the package with the file it lies in. */
interface IPackagedDocument {
    file: string;
    document: ServiceConfiguration;
}

/** A document of depot: `_hid`, `type`, `bundle`, then the unit key, then the rest. */
function own(file: string, hid: string, type: string, feature: string | undefined, rest: Record<string, unknown>): IPackagedDocument {
    return { file, document: { _hid: hid, type, bundle: DEPOT, ...feature === undefined ? {} : { feature }, ...rest } };
}

function documentsOf(version: DependentVersion, variant: DependentVariant | undefined): Array<IPackagedDocument> {
    const invoicing = 'features/invoicing';
    const ledger = 'features/ledger';
    const customsDesk = 'features/customsDesk';
    const coreRequires = variant === 'withMissingBundle' ? requiresList(CORE_REQUIRES, [{ bundle: WAREHOUSE, label: 'Warehouse' }]) : requiresList(CORE_REQUIRES);
    const shipmentSlots = [slot('left', DEPOT_HIDS.shipmentNo), slot('right', HIDS.note), ...variant === 'withForeignReach' ? [slot('bottom', HIDS.title)] : []];
    const invoicingRequires = variant === 'withAppLessFeature'
        ? requiresList(INVOICING_REQUIRES, [{ bundle: MASTERDATA, feature: MASTERDATA_FEATURE, label: 'Catalog' }])
        : requiresList(INVOICING_REQUIRES);
    const invoicingSlots = [
        slot('left', HIDS.invoiceNo),
        slot('right', DEPOT_HIDS.ledgerNo),
        ...variant === 'withAppLessFeature' ? [slot('bottom', MASTERDATA_FEATURE_FIELD)] : [],
    ];
    const ledgerRequires = variant === 'withCycle'
        ? { requires: [{ bundle: DEPOT, feature: INVOICING, label: 'Invoicing' }] }
        : version === 'a2' ? { requires: [{ bundle: SAFETY, feature: BILLING, label: 'Billing' }] } : {};

    return [
        { file: 'depot.bundle.yml', document: { _hid: DEPOT, type: 'bundle', name: 'depot', label: 'Depot', requires: coreRequires } },
        // The core.
        own('entities/shipment.entity.yml', DEPOT_HIDS.shipment, 'entity', undefined, { name: 'shipment', label: 'Shipment', fields: { shipmentNo: DEPOT_HIDS.shipmentNo } }),
        own('fields/shipmentNo.field.yml', DEPOT_HIDS.shipmentNo, 'field', undefined, { fieldType: 'string', name: 'shipmentNo', label: 'Shipment number' }),
        own('forms/shipmentForm.form.yml', DEPOT_HIDS.shipmentForm, 'form', undefined, {
            name: 'shipmentForm', label: 'Shipment', entity: DEPOT_HIDS.shipment, layouts: [{ layout: SIDEBAR_LAYOUT, slots: shipmentSlots }],
        }),
        own('menus/depot.menu.yml', DEPOT_HIDS.depotMenu, 'menu', undefined, {
            name: 'depot', label: 'Depot', parent: variant === 'withCoreIntoOwnFeature' ? DEPOT_HIDS.invoicingMenu : HIDS.ordersMenu, action: menuAction('depotMenuAction', 'depot'),
        }),
        own('translation.depot.de.yml', DEPOT_HIDS.coreTranslation, 'translation', undefined, { language: 'de', strings: { Depot: 'Lager' } }),
        // A dock of the core into the core of safety: only identity and the field it adds.
        { file: 'docks/safety/order.entity.yml', document: { _hid: HIDS.order, type: 'entity', bundle: SAFETY, name: 'order', fields: { shipmentNo: DEPOT_HIDS.shipmentNo } } },
        // invoicing, first in package order, needs ledger, which comes after it.
        own(`${invoicing}/invoicing.feature.yml`, INVOICING, 'feature', undefined, { name: 'invoicing', label: 'Invoicing', requires: invoicingRequires }),
        own(`${invoicing}/forms/invoicingForm.form.yml`, DEPOT_HIDS.invoicingForm, 'form', INVOICING, {
            name: 'invoicingForm', label: 'Invoicing', entity: DEPOT_HIDS.shipment, layouts: [{ layout: SIDEBAR_LAYOUT, slots: invoicingSlots }],
        }),
        own(`${invoicing}/menus/invoicing.menu.yml`, DEPOT_HIDS.invoicingMenu, 'menu', INVOICING, { name: 'invoicing', label: 'Invoicing', action: menuAction('invoicingMenuAction', 'invoicing') }),
        // ledger.
        own(`${ledger}/ledger.feature.yml`, LEDGER, 'feature', undefined, { name: 'ledger', label: 'Ledger', ...ledgerRequires }),
        own(`${ledger}/fields/ledgerNo.field.yml`, DEPOT_HIDS.ledgerNo, 'field', LEDGER, { fieldType: 'string', name: 'ledgerNo', label: 'Ledger number' }),
        own(`${ledger}/docks/shipment.entity.yml`, DEPOT_HIDS.shipment, 'entity', LEDGER, { name: 'shipment', fields: { ledgerNo: DEPOT_HIDS.ledgerNo } }),
        // customsDesk.
        own(`${customsDesk}/customsDesk.feature.yml`, CUSTOMS_DESK, 'feature', undefined, { name: 'customsDesk', label: 'Customs desk', requires: requiresList(CUSTOMS_DESK_REQUIRES) }),
        own(`${customsDesk}/menus/customsDesk.menu.yml`, DEPOT_HIDS.customsDeskMenu, 'menu', CUSTOMS_DESK, {
            name: 'customsDesk', label: 'Customs desk', action: menuAction('customsDeskMenuAction', 'customsDesk'),
        }),
        // a2: the entity ledger owns, last, so a1 and a2 line up document by document.
        ...version === 'a2' ? [own(`${ledger}/entities/ledgerEntry.entity.yml`, DEPOT_HIDS.ledgerEntry, 'entity', LEDGER, {
            name: 'ledgerEntry', label: 'Ledger entry', fields: { ledgerNo: DEPOT_HIDS.ledgerNo, invoiceNo: HIDS.invoiceNo },
        })] : [],
    ];
}

/** A migration that sets a default for a field of an entity of depot, shipment unless one is named. */
function setDefault(version: string, label: string, field: string, feature?: string, entity = 'shipment'): IAppMigration {
    return {
        bundle: 'depot',
        version,
        label,
        operations: [{ action: 'setDefault', params: { entity, bundle: 'depot', name: field, default: '-' } }],
        ...feature === undefined ? {} : { feature },
    };
}

/** The migrations of a version with their file names, in file name order. */
function migrationsOf(version: DependentVersion, variant: DependentVariant | undefined): Array<{ file: string; migration: IAppMigration }> {
    return [
        { file: '0001__core.migration.yml', migration: setDefault('1.0.0', 'core 1.0.0', 'shipmentNo') },
        ...variant === 'withCoreMigrationIntoFeature' ? [{ file: '0002__core.migration.yml', migration: setDefault('1.0.0', 'core into ledger 1.0.0', 'ledgerNo') }] : [],
        ...version === 'a2' ? [{ file: '0003__ledger.migration.yml', migration: setDefault('1.1.0', 'ledger 1.1.0', 'invoiceNo', LEDGER, 'ledgerEntry') }] : [],
    ];
}

/**
 * A version of the dependent package, plain or as one variant. Every call builds it anew, so a spec
 * may change what it gets. The list and the folders of the image hold the same documents.
 */
export function dependentPackage(version: DependentVersion = 'a1', variant?: DependentVariant): IFeaturePackage {
    const documents = documentsOf(version, variant);
    const migrations = migrationsOf(version, variant);
    return {
        version: DEPENDENT_APP_VERSIONS[version],
        configurations: documents.map(({ document }) => document),
        migrations: migrations.map((entry) => entry.migration),
        folders: {
            config: documents.map(({ file, document }) => ({ name: file, content: yaml.dump(document) })),
            migrations: migrations.map(({ file, migration }) => ({ name: file, content: yaml.dump(migration) })),
        },
    };
}

/**
 * The feature catalog of masterdata as a tree holds it, though no app delivers it: its yml and its
 * field. Seed it next to the masterdata seed.
 */
export function masterdataFeatureSeed(): TreeFiles {
    return {
        'masterdata/features/catalog/catalog.feature.yml': yaml.dump({ _hid: MASTERDATA_FEATURE, type: 'feature', bundle: MASTERDATA, name: 'catalog', label: 'Catalog' }),
        'masterdata/features/catalog/fields/catalogNo.field.yml': yaml.dump({
            _hid: MASTERDATA_FEATURE_FIELD, type: 'field', bundle: MASTERDATA, feature: MASTERDATA_FEATURE, fieldType: 'string', name: 'catalogNo', label: 'Catalog number',
        }),
    };
}
