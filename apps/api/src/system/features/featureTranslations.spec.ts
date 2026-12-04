import { fixtureHid } from '../../../test/configTree/configTree.js';
import { BILLING, HIDS, MASTERDATA, SAFETY, TRACKING, featurePackage, stripFeatures } from '../../../test/delivery/featurePackage.js';
import type { DeliveredDocument } from './deliveryUnits.js';
import { mergeUnitTranslations, translationConflicts } from './featureTranslations.js';

/**
 * @file Specs of the translations of the units of a package (featureTranslations.ts). The
 * translation documents of different units with the same bundle and language become one document:
 * the core's hid (else the first feature's), the strings of the core first, and no `feature`.
 * Documents of one unit stay as they are, so a package without features has its translations
 * delivered as they are. A key with two values in two units of one bundle and language is a conflict of the whole
 * package. The fixture is the versioned feature package of the delivery specs (test/delivery).
 */

/** A translation document of the bundle safety. */
function translation(hid: string, language: string, strings: Record<string, string>, feature?: string, bundle: string = SAFETY): DeliveredDocument {
    return { _hid: hid, type: 'translation', bundle, ...feature === undefined ? {} : { feature }, language, strings };
}

/** The translations of v1: the core, tracking and billing, all German. */
function v1Translations(): Array<DeliveredDocument> {
    return featurePackage('v1').configurations.filter((document) => document.type === 'translation');
}

/** The v1 package without the translations of the named units. */
function v1Without(...hids: Array<string>): Array<DeliveredDocument> {
    return featurePackage('v1').configurations.filter((document) => !hids.includes(String(document._hid)));
}

describe('mergeUnitTranslations', () => {
    // The core and tracking each deliver a German translation of safety.
    it('merges the translations of the core and a feature into one document with the core hid, no feature, and the strings of the core first', () => {
        const selected = v1Without(HIDS.billingTranslation);

        const merged = mergeUnitTranslations(selected).filter((document) => document.type === 'translation');

        expect(merged).toEqual([{ _hid: HIDS.coreTranslation, type: 'translation', bundle: SAFETY, language: 'de', strings: { Orders: 'Aufträge', Tracking: 'Sendungsverfolgung' } }]);
        expect(Object.keys(merged[0])).toEqual(['_hid', 'type', 'bundle', 'language', 'strings']);
        expect(Object.keys(merged[0].strings as Record<string, string>)).toEqual(['Orders', 'Tracking']);
    });

    it('puts the merged document where the core translation lies and keeps every other document as it is', () => {
        const selected = v1Without(HIDS.billingTranslation);

        const result = mergeUnitTranslations(selected);

        const kept = selected.filter((document) => document._hid !== HIDS.trackingTranslation);
        expect(result).toHaveLength(kept.length);
        result.forEach((document, index) => {
            if (document.type === 'translation') {
                expect(kept[index]._hid).toBe(HIDS.coreTranslation);
            } else {
                expect(document).toBe(kept[index]);
            }
        });
    });

    // The feature's document comes first in the package.
    it('keeps the core hid and the strings of the core first when the feature\'s translation comes first', () => {
        const core = translation(HIDS.coreTranslation, 'de', { Orders: 'Aufträge' });
        const tracking = translation(HIDS.trackingTranslation, 'de', { Tracking: 'Sendungsverfolgung' }, TRACKING);

        const merged = mergeUnitTranslations([tracking, core]);

        expect(merged).toEqual([{ _hid: HIDS.coreTranslation, type: 'translation', bundle: SAFETY, language: 'de', strings: { Orders: 'Aufträge', Tracking: 'Sendungsverfolgung' } }]);
        expect(Object.keys(merged[0].strings as Record<string, string>)).toEqual(['Orders', 'Tracking']);
    });

    it('merges every selected unit, the core first and the features in package order', () => {
        const merged = mergeUnitTranslations(v1Translations().reverse());

        expect(merged).toHaveLength(1);
        expect(merged[0]._hid).toBe(HIDS.coreTranslation);
        expect(Object.keys(merged[0].strings as Record<string, string>)).toEqual(['Orders', 'Billing', 'Tracking']);
    });

    it('takes the hid of the first selected feature when the core delivers no translation of that language', () => {
        const tracking = translation(HIDS.trackingTranslation, 'de', { Tracking: 'Sendungsverfolgung' }, TRACKING);
        const billing = translation(HIDS.billingTranslation, 'de', { Billing: 'Abrechnung' }, BILLING);

        expect(mergeUnitTranslations([tracking, billing])).toEqual([
            { _hid: HIDS.trackingTranslation, type: 'translation', bundle: SAFETY, language: 'de', strings: { Tracking: 'Sendungsverfolgung', Billing: 'Abrechnung' } },
        ]);
        expect(mergeUnitTranslations([billing, tracking])[0]._hid).toBe(HIDS.billingTranslation);
    });

    it('leaves the documents of one unit as they are: two core documents of one language, and a feature\'s document alone', () => {
        const stripped = stripFeatures(featurePackage('v1').configurations);
        const alone = [translation(HIDS.trackingTranslation, 'de', { Tracking: 'Sendungsverfolgung' }, TRACKING)];

        const result = mergeUnitTranslations(stripped);

        expect(stripped.filter((document) => document.type === 'translation')).toHaveLength(3);
        expect(result).toHaveLength(stripped.length);
        result.forEach((document, index) => expect(document).toBe(stripped[index]));
        expect(mergeUnitTranslations(alone)[0]).toBe(alone[0]);
    });

    it('merges only documents of one bundle and one language', () => {
        const core = translation(HIDS.coreTranslation, 'de', { Orders: 'Aufträge' });
        const trackingEn = translation(HIDS.trackingTranslation, 'en', { Tracking: 'Tracking' }, TRACKING);
        const billingMasterdata = translation(HIDS.billingTranslation, 'de', { Billing: 'Abrechnung' }, BILLING, MASTERDATA);
        const selected = [core, trackingEn, billingMasterdata];

        const result = mergeUnitTranslations(selected);

        expect(result).toHaveLength(3);
        result.forEach((document, index) => expect(document).toBe(selected[index]));
    });

    it('merges two core documents and a feature\'s document of one language into one, both core documents first', () => {
        const coreSecond = fixtureHid('Translation', 'translationEn');
        const selected = [
            translation(HIDS.coreTranslation, 'de', { Orders: 'Aufträge' }),
            translation(HIDS.trackingTranslation, 'de', { Tracking: 'Sendungsverfolgung' }, TRACKING),
            translation(coreSecond, 'de', { Note: 'Notiz' }),
        ];

        const merged = mergeUnitTranslations(selected);

        expect(merged).toHaveLength(1);
        expect(merged[0]._hid).toBe(HIDS.coreTranslation);
        expect(Object.keys(merged[0].strings as Record<string, string>)).toEqual(['Orders', 'Note', 'Tracking']);
    });

    it('puts the merged document where the core translation lies, also behind a feature\'s translation and another document', () => {
        const tracking = translation(HIDS.trackingTranslation, 'de', { Tracking: 'Sendungsverfolgung' }, TRACKING);
        const bundle: DeliveredDocument = { _hid: SAFETY, type: 'bundle', name: 'safety', label: 'Safety' };
        const core = translation(HIDS.coreTranslation, 'de', { Orders: 'Aufträge' });

        const result = mergeUnitTranslations([tracking, bundle, core]);

        expect(result).toHaveLength(2);
        expect(result[0]).toBe(bundle);
        expect(result[1]._hid).toBe(HIDS.coreTranslation);
    });

    it('keeps the last value of a key that the core gives twice, as two core documents written one after the other do', () => {
        const coreSecond = fixtureHid('Translation', 'translationEn');
        const selected = [
            translation(HIDS.coreTranslation, 'de', { Orders: 'Aufträge' }),
            translation(coreSecond, 'de', { Orders: 'Bestellungen' }),
            translation(HIDS.trackingTranslation, 'de', { Tracking: 'Sendungsverfolgung' }, TRACKING),
        ];

        const merged = mergeUnitTranslations(selected);

        expect(merged).toHaveLength(1);
        expect(merged[0].strings).toEqual({ Orders: 'Bestellungen', Tracking: 'Sendungsverfolgung' });
    });

    it('drops a value that is no text from the merged strings and keeps the others', () => {
        const strings: unknown = { Orders: 'Aufträge', Count: 2 };
        const core: DeliveredDocument = { _hid: HIDS.coreTranslation, type: 'translation', bundle: SAFETY, language: 'de', strings };
        const tracking = translation(HIDS.trackingTranslation, 'de', { Tracking: 'Sendungsverfolgung' }, TRACKING);

        const merged = mergeUnitTranslations([core, tracking]);

        expect(merged[0].strings).toEqual({ Orders: 'Aufträge', Tracking: 'Sendungsverfolgung' });
    });

    it('changes none of the documents it is given', () => {
        const selected = v1Translations();
        const before = JSON.parse(JSON.stringify(selected)) as Array<DeliveredDocument>;

        mergeUnitTranslations(selected);

        expect(selected).toEqual(before);
    });
});

describe('translationConflicts', () => {
    it('finds none in the feature package', () => {
        expect(translationConflicts(featurePackage('v1').configurations)).toEqual([]);
        expect(translationConflicts(featurePackage('v2').configurations)).toEqual([]);
    });

    // The core and tracking give the key Orders two values.
    it('names the key and both units when two units give one key two values', () => {
        const whole = featurePackage('v1').configurations.map((document) => (
            document._hid === HIDS.trackingTranslation ? { ...document, strings: { Orders: 'Bestellungen', Tracking: 'Sendungsverfolgung' } } : document
        ));

        expect(translationConflicts(whole)).toEqual([
            'translation "de" of bundle "safety": key "Orders" is "Aufträge" in the core and "Bestellungen" in feature "tracking"'
            + ' — a key has one value in every unit of a bundle and language',
        ]);
    });

    it('checks the whole package: a unit that is off conflicts too', () => {
        const whole = featurePackage('v1').configurations.map((document) => (
            document._hid === HIDS.billingTranslation ? { ...document, strings: { Tracking: 'Verfolgung' } } : document
        ));

        expect(translationConflicts(whole)).toEqual([
            'translation "de" of bundle "safety": key "Tracking" is "Sendungsverfolgung" in feature "tracking" and "Verfolgung" in feature "billing"'
            + ' — a key has one value in every unit of a bundle and language',
        ]);
    });

    it('passes the same key with the same value in two units', () => {
        const whole = featurePackage('v1').configurations.map((document) => (
            document._hid === HIDS.trackingTranslation ? { ...document, strings: { Orders: 'Aufträge', Tracking: 'Sendungsverfolgung' } } : document
        ));

        expect(translationConflicts(whole)).toEqual([]);
    });

    it('leaves two values inside one unit to the writer, and other languages and bundles apart', () => {
        const coreSecond = fixtureHid('Translation', 'translationEn');
        const whole = [
            translation(HIDS.coreTranslation, 'de', { Orders: 'Aufträge' }),
            translation(coreSecond, 'de', { Orders: 'Bestellungen' }),
            translation(HIDS.trackingTranslation, 'en', { Orders: 'Orders' }, TRACKING),
            translation(HIDS.billingTranslation, 'de', { Orders: 'Aufträge der Stammdaten' }, BILLING, MASTERDATA),
        ];

        expect(translationConflicts(whole)).toEqual([]);
        expect(translationConflicts(stripFeatures(whole))).toEqual([]);
    });

    it('finds the other unit when the core gives a key two values and a feature agrees with only one of them', () => {
        const coreSecond = fixtureHid('Translation', 'translationEn');
        const whole = [
            translation(HIDS.coreTranslation, 'de', { Orders: 'Aufträge' }),
            translation(coreSecond, 'de', { Orders: 'Bestellungen' }),
            translation(HIDS.trackingTranslation, 'de', { Orders: 'Aufträge' }, TRACKING),
        ];

        expect(translationConflicts(whole)).toEqual([
            `translation "de" of bundle "${SAFETY}": key "Orders" is "Bestellungen" in the core and "Aufträge" in feature "${TRACKING}"`
            + ' — a key has one value in every unit of a bundle and language',
        ]);
    });

    it('gives one line per key, and names a unit by its hid when the package holds no yml of it', () => {
        const unknown = fixtureHid('Feature', 'featureNamesake');
        const whole = [
            translation(HIDS.coreTranslation, 'de', { Orders: 'Aufträge', Tracking: 'Sendungsverfolgung' }, undefined, MASTERDATA),
            translation(HIDS.trackingTranslation, 'de', { Orders: 'Bestellungen', Tracking: 'Verfolgung' }, unknown, MASTERDATA),
            translation(HIDS.billingTranslation, 'de', { Orders: 'Order' }, BILLING, MASTERDATA),
        ];

        expect(translationConflicts(whole)).toEqual([
            `translation "de" of bundle "${MASTERDATA}": key "Orders" is "Aufträge" in the core and "Bestellungen" in feature "${unknown}"`
            + ' — a key has one value in every unit of a bundle and language',
            `translation "de" of bundle "${MASTERDATA}": key "Tracking" is "Sendungsverfolgung" in the core and "Verfolgung" in feature "${unknown}"`
            + ' — a key has one value in every unit of a bundle and language',
        ]);
    });
});
