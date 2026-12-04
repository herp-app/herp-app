import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ICounterDefinition } from './ICounter.js';
import type { IMenu } from './IMenu.js';
import type { IMigrationOperationParams } from './IMigration.js';
import { FEATURE_HID_PREFIX, FEATURE_KEY, FEATURE_TYPE } from './IFeature.js';
import { CONFIG_TYPES } from './configTypes.js';

/**
 * @file Covers the names of a feature that the whole code shares (its config type, the key a document
 * carries and the type in its hid), and the key `feature` on the shared contracts, at compile time
 * (`tsc -p tsconfig.test.json`): a migration operation can carry it as a Feature hid or as null, and
 * the two document shapes without an index signature, menu and counter definition, can hold it.
 */

/** Exact type equality: true only when each type is assignable to the other in every position. */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

// Every hid here is from `herp-cli hid`. Most are the fixture hids of the api specs.
const FEATURE = 'Feature.6b0c9dc4af1ef5ae44d841aa';
const BUNDLE = 'Bundle.6ae0c02263af6111bc32e306';
/** The action block of the two menus. */
const ACTION = { _hid: 'Field__block.6b0cb7801c859eb8e2fd5790', delete: true };

// The param is a declared one: a hid sets the key and null deletes it. The index signature alone says unknown.
const paramIsDeclared: Equals<IMigrationOperationParams['feature'], string | null | undefined> = true;

const menuOfFeature: IMenu = {
    _hid: 'Menu.6ae0c0360d9019a408145560', type: 'menu', bundle: BUNDLE, feature: FEATURE, name: 'parcels', label: 'Parcels', action: ACTION,
};

const counterOfFeature: ICounterDefinition = {
    _hid: 'Counter.6ae0c04d34244ae299258f51', type: 'counter', bundle: BUNDLE, feature: FEATURE, name: 'parcelNumber',
};

// A document of the core holds no such key.
const menuOfCore: IMenu = { _hid: 'Menu.6ae0c03f4a1d32354cd3aca7', type: 'menu', bundle: BUNDLE, name: 'home', label: 'Home', action: ACTION };

describe('the key feature on the shared contracts', () => {
    it('is a declared param of a migration operation', () => {
        assert.equal(paramIsDeclared, true);
        const set: IMigrationOperationParams = { name: 'parcels', feature: FEATURE };
        const cleared: IMigrationOperationParams = { name: 'parcels', feature: null };
        assert.equal(set.feature, FEATURE);
        assert.equal(cleared.feature, null);
    });

    it('is an optional key of a menu and of a counter definition', () => {
        assert.equal(menuOfFeature.feature, FEATURE);
        assert.equal(counterOfFeature.feature, FEATURE);
        assert.equal(menuOfCore.feature, undefined);
    });
});

describe('the names of a feature', () => {
    it('are the words the ymls use', () => {
        assert.equal(FEATURE_TYPE, 'feature');
        assert.equal(FEATURE_KEY, 'feature');
        assert.equal(FEATURE_HID_PREFIX, 'Feature');
    });

    it('name the config type row of a feature', () => {
        const row = CONFIG_TYPES.find((candidate) => candidate.type === FEATURE_TYPE);
        assert.equal(row?.prefix, FEATURE_HID_PREFIX);
    });
});
