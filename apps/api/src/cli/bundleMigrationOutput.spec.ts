import * as yaml from 'js-yaml';
import type { IValues } from 'herp-types';
import { bundleMigrationOutput } from './bundleMigrationOutput.js';
import { bundleToEnsureOperations, unknownFeatureProblems } from '../system/migrations/bundleToEnsureOperations.js';
import { FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID, FIXTURE_FEATURE, FIXTURE_FEATURE_HID, fixtureHid } from '../../test/configTree/configTree.js';

/**
 * @file Spec of bundleMigrationOutput, the part of the export-bundle-migration command that runs
 * before any write. It takes only the documents of the named bundle. It builds the migration file,
 * or it names why nothing is written and builds no file: the bundle is not there, or a document of
 * the bundle names a feature the export does not hold.
 */

const OTHER_BUNDLE_HID = fixtureHid('Bundle', 'secondBundle');
const OTHER_FEATURE_HID = fixtureHid('Feature', 'featureNamesake');

const bundle: IValues = { _hid: FIXTURE_BUNDLE_HID, type: 'bundle', name: FIXTURE_BUNDLE, label: 'Safety net' };
const form: IValues = { _hid: fixtureHid('Form', 'formDoc'), type: 'form', bundle: FIXTURE_BUNDLE_HID, name: 'parcelForm', label: 'Parcel form', layouts: [] };
const tracking: IValues = { _hid: FIXTURE_FEATURE_HID, type: 'feature', bundle: FIXTURE_BUNDLE_HID, name: FIXTURE_FEATURE, label: 'Tracking' };

/** A view of the fixture bundle. */
const view = (extra: Record<string, unknown> = {}): IValues => ({
    _hid: fixtureHid('View', 'viewDoc'), type: 'view', bundle: FIXTURE_BUNDLE_HID, name: 'parcels', label: 'Parcels', viewType: { table: {} }, ...extra,
});

const otherBundle: IValues = { _hid: OTHER_BUNDLE_HID, type: 'bundle', name: 'neighbour', label: 'Neighbour' };

/** A view of the other bundle. */
const otherView = (extra: Record<string, unknown> = {}): IValues => ({
    _hid: fixtureHid('View', 'neighbourView'), type: 'view', bundle: OTHER_BUNDLE_HID, name: 'others', label: 'Others', viewType: { table: {} }, ...extra,
});

/** The migration file the capture of `own` gives, as the command writes it. */
const fileOf = (own: Array<IValues>, label: string): unknown => ({
    bundle: FIXTURE_BUNDLE,
    label,
    operations: bundleToEnsureOperations(own, FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID),
});


describe('bundleMigrationOutput', () => {

    it('builds the migration from the documents of the named bundle only', () => {
        const result = bundleMigrationOutput([otherBundle, otherView(), bundle, form, view()], FIXTURE_BUNDLE);

        if ('problems' in result) {
            throw new Error(`refused: ${result.problems.join(' | ')}`);
        }
        expect(yaml.load(result.output)).toEqual(fileOf([bundle, form, view()], `Capture of ${FIXTURE_BUNDLE}`));
        expect(result.operationCount).toBe(3);
    });


    it('writes the given label into the migration', () => {
        const result = bundleMigrationOutput([bundle, form], FIXTURE_BUNDLE, 'Parcels for live');

        if ('problems' in result) {
            throw new Error(`refused: ${result.problems.join(' | ')}`);
        }
        expect(yaml.load(result.output)).toEqual(fileOf([bundle, form], 'Parcels for live'));
    });


    it('names a bundle the documents do not hold, and builds nothing', () => {
        expect(bundleMigrationOutput([bundle, form], 'nowhere')).toEqual({
            problems: ['Bundle "nowhere" not found in the configurations folder'],
        });
    });


    // A replay of such a migration writes the bundle and stops at the first document of the
    // missing feature. So the command must have nothing it could write.
    it('builds nothing when a document names a feature the export does not hold: a heading, then one line per document', () => {
        const own = [bundle, form, view({ feature: FIXTURE_FEATURE_HID })];
        const lines = unknownFeatureProblems(own);
        expect(lines).toHaveLength(1);

        const result = bundleMigrationOutput(own, FIXTURE_BUNDLE);

        expect(result).toEqual({
            problems: [
                `Bundle "${FIXTURE_BUNDLE}" is not exported: 1 document(s) name a feature the export does not hold. Nothing was written.`,
                ...lines,
            ],
        });
        expect('output' in result).toBe(false);
    });


    it('builds the migration when the bundle holds the feature its documents name', () => {
        const own = [bundle, form, view({ feature: FIXTURE_FEATURE_HID }), tracking];

        const result = bundleMigrationOutput(own, FIXTURE_BUNDLE);

        if ('problems' in result) {
            throw new Error(`refused: ${result.problems.join(' | ')}`);
        }
        expect(yaml.load(result.output)).toEqual(fileOf(own, `Capture of ${FIXTURE_BUNDLE}`));
        expect(result.operationCount).toBe(4);
    });


    // Only the documents of the named bundle go into the migration, so only they are asked.
    it('is not stopped by a document of another bundle that names a missing feature', () => {
        const foreign = otherView({ feature: OTHER_FEATURE_HID });
        expect(unknownFeatureProblems([foreign])).toHaveLength(1);

        const result = bundleMigrationOutput([bundle, form, otherBundle, foreign], FIXTURE_BUNDLE);

        if ('problems' in result) {
            throw new Error(`refused: ${result.problems.join(' | ')}`);
        }
        expect(yaml.load(result.output)).toEqual(fileOf([bundle, form], `Capture of ${FIXTURE_BUNDLE}`));
    });
});
