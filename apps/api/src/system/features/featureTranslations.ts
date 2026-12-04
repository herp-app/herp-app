import { UnitNames, unitFeatureOf, type DeliveredDocument } from './deliveryUnits.js';

/**
 * @file The translations of the units of a package. Each unit may ship its own translation document
 * per bundle and language, and carries `feature` on it as a marker only. The delivery still writes
 * one document per bundle and language: the selection merges the documents of different units into
 * one (mergeUnitTranslations). A key with two values in two units of one bundle and language is a
 * conflict of the whole package (translationConflicts), so the file never depends on which units
 * are on or on the order of the package.
 *
 * Two documents of one unit with the same bundle and language stay as they are, and two values of a
 * key inside one unit are no conflict: the writer keeps the last one. So a package without features
 * has its translations delivered as they are. Pure: no service and no instance.
 */

/** Whether a document is a translation. */
function isTranslation(document: DeliveredDocument): boolean {
    return document.type === 'translation';
}

/** The bundle and language of a translation, as one text. */
function groupKeyOf(document: DeliveredDocument): string {
    return JSON.stringify([String(document.bundle ?? ''), String(document.language ?? '')]);
}

/** The unit of a translation inside its bundle: its feature, '' for the core. */
function unitOf(document: DeliveredDocument): string {
    return unitFeatureOf(document) ?? '';
}

/** The strings of a translation document: its plain string values. */
function stringsOf(document: DeliveredDocument): Array<[string, string]> {
    const strings = document.strings;
    if (strings === null || typeof strings !== 'object' || Array.isArray(strings)) {
        return [];
    }
    return Object.entries(strings as Record<string, unknown>)
        .filter((entry): entry is [string, string] => typeof entry[1] === 'string');
}

/** The translations of a list, grouped by bundle and language, each group in list order. */
function groupsOf(documents: ReadonlyArray<DeliveredDocument>): Map<string, Array<DeliveredDocument>> {
    const groups = new Map<string, Array<DeliveredDocument>>();
    for (const document of documents) {
        if (isTranslation(document)) {
            const key = groupKeyOf(document);
            groups.set(key, [...groups.get(key) ?? [], document]);
        }
    }
    return groups;
}

/**
 * The documents of one bundle and language as one document. The base is the first core document,
 * else the first document. It keeps the base's keys and hid, has no `feature`, and holds the
 * strings of the core documents first, then those of the features, each in list order. The last
 * value of a key wins, as when the documents are written one after the other. A value that is no
 * text is left out.
 */
function mergedOf(group: ReadonlyArray<DeliveredDocument>): DeliveredDocument {
    const core = group.filter((document) => unitOf(document) === '');
    const features = group.filter((document) => unitOf(document) !== '');
    const base = core[0] ?? group[0];
    const strings: Record<string, string> = {};
    for (const document of [...core, ...features]) {
        for (const [key, value] of stringsOf(document)) {
            strings[key] = value;
        }
    }
    const { feature: _feature, ...rest } = base;
    return { ...rest, strings };
}

/**
 * The selected documents with the translations of different units merged into one document per
 * bundle and language. The merged document has the hid of the core's document, else the hid of the
 * first selected feature's, no `feature`, and the strings of the core first. It lies where the
 * document whose hid it keeps lay, and the other documents of its group are gone. A group whose
 * documents all belong to one unit stays as it is. Every other document is passed on as the same
 * object, so the caller can find it in the whole package. The input is not changed.
 */
export function mergeUnitTranslations(selected: Array<DeliveredDocument>): Array<DeliveredDocument> {
    const replaced = new Map<DeliveredDocument, DeliveredDocument | undefined>();
    for (const group of groupsOf(selected).values()) {
        if (new Set(group.map(unitOf)).size < 2) {
            continue;
        }
        const base = group.find((document) => unitOf(document) === '') ?? group[0];
        for (const document of group) {
            replaced.set(document, document === base ? mergedOf(group) : undefined);
        }
    }
    if (replaced.size === 0) {
        return selected;
    }
    return selected.flatMap((document) => {
        if (!replaced.has(document)) {
            return [document];
        }
        const merged = replaced.get(document);
        return merged === undefined ? [] : [merged];
    });
}

/**
 * One line per translation key that has two values in two units of the same bundle and language,
 * over the whole package, whatever is selected. The line names the key and two of its values with
 * their units: the first value, in package order, that another unit gives another value, and the
 * first such other value. Two values in one unit are no conflict: the writer keeps the last one.
 */
export function translationConflicts(whole: ReadonlyArray<DeliveredDocument>): Array<string> {
    const names = new UnitNames(whole);
    const unitName = (feature: string): string => (feature === '' ? 'the core' : `feature ${names.feature(feature)}`);
    const lines: Array<string> = [];
    for (const group of groupsOf(whole).values()) {
        // Every value of every key, with its unit, in package order.
        const values = new Map<string, Array<{ unit: string; value: string }>>();
        for (const document of group) {
            for (const [key, value] of stringsOf(document)) {
                values.set(key, [...values.get(key) ?? [], { unit: unitOf(document), value }]);
            }
        }
        for (const [key, given] of values) {
            const first = given.find((one) => given.some((other) => other.unit !== one.unit && other.value !== one.value));
            const second = first && given.find((other) => other.unit !== first.unit && other.value !== first.value);
            if (first && second) {
                lines.push(
                    `translation ${JSON.stringify(String(group[0].language ?? ''))} of bundle ${names.bundle(String(group[0].bundle ?? ''))}: `
                    + `key ${JSON.stringify(key)} is ${JSON.stringify(first.value)} in ${unitName(first.unit)} `
                    + `and ${JSON.stringify(second.value)} in ${unitName(second.unit)} — a key has one value in every unit of a bundle and language`,
                );
            }
        }
    }
    return lines;
}
