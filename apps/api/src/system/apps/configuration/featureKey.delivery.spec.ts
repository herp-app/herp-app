import { FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID, FIXTURE_FEATURE, FIXTURE_FEATURE_FOLDER, FIXTURE_FEATURE_HID } from '../../../../test/configTree/configTree.js';
import { MINIMAL_DOCUMENT_TYPES, minimalDocumentOf, ofFeature } from '../../../../test/configTypes/featureKeyField.js';
import { useDeliveryTree } from '../../../../test/delivery/deliveryHarness.js';
import ConfigTypeRegistry from '../../configTypes/ConfigTypeRegistry.js';
import { carriesFeatureKey } from '../../configTypes/defineConfigType.js';
import type { IValues } from '../../fields/BaseCollection.js';
import type { ServiceConfiguration } from './appConfigurationGroups.js';

/**
 * @file The key `feature` in the delivery of an app, from the package to the running registries.
 * An app ships its bundle, one feature of it, and for every type that carries the key a document
 * of the core and a document of the feature. The package goes the way an install takes: the review
 * (appConfigurationChanges), the apply (applyAppConfigurations) into a real MigrationService and
 * ConfigMigrationAdapter on a temp tree, and the reload of every registry that follows an apply.
 * The delivery harness (test/delivery/deliveryHarness.ts) provides the tree and all of these steps.
 *
 * The first delivery creates every object. It writes the yml of the feature right after the bundle
 * and before every document. A document of the feature gets the key right after `bundle` and lies
 * below the folder of the feature. A document of the core gets no key and lies in the core folder.
 *
 * After the reload every document of the feature is held with its key, and its yml still holds it.
 * Then the same package is unchanged for every object, and applying it runs no operation and
 * writes no file. A second version that returns documents to the core reports an update for them
 * alone. It takes their key out of the yml, leaves the file where it lies, and after the reload
 * they are held without the key.
 *
 * A load writes a document back when its schema changes it. The harness writes it into the yml in
 * place, the way ConfigurationDAO.set does it, so the tree shows what a real instance would hold.
 * A schema that does not know the key writes the document back without it. Then the same package
 * is an update again on every delivery.
 */

const B = FIXTURE_BUNDLE_HID;
const FEATURE = FIXTURE_FEATURE_HID;
const APP = { name: 'safety-app', bundle: B };

const REGISTRY = ConfigTypeRegistry.getInstance();

/** A delivered object by a name a failure can be read by: its type and its name. */
type Named<T> = Record<string, T>;

function titleOf(type: string, document: 'ofCore' | 'ofFeature'): string {
    return `${type} ${document}`;
}

/** The folder of a type below its bundle or its feature. */
function folderOf(type: string): string {
    const folder = REGISTRY.get(type)?.info.folder;
    if (!folder || !('bundle' in folder)) {
        throw new Error(`${type} is not filed below its bundle`);
    }
    return folder.bundle;
}

/** Where the writer files a new document of the package. */
function fileOf(type: string, document: 'ofCore' | 'ofFeature'): string {
    const unit = document === 'ofFeature' ? `${FIXTURE_FEATURE_FOLDER}/` : '';
    return `${FIXTURE_BUNDLE}/${unit}${folderOf(type)}/${document}.${type}.yml`;
}

const BUNDLE_FILE = `${FIXTURE_BUNDLE}/${FIXTURE_BUNDLE}.bundle.yml`;
const FEATURE_FILE = `${FIXTURE_BUNDLE}/${FIXTURE_FEATURE_FOLDER}/${FIXTURE_FEATURE}.feature.yml`;

/** A delivered configuration of a type. */
function delivered(type: string, document: IValues): ServiceConfiguration {
    return { ...document, type };
}

/** A document of the package, as its yml in the app holds it without the key. */
function packaged(type: string, document: 'ofCore' | 'ofFeature'): IValues {
    const minimal = minimalDocumentOf(type, { name: document, hex: document === 'ofFeature' ? 'anyDoc' : 'anySibling' });
    // An entity lists the field of its unit, as every real one does. The capture docks the field on it.
    return type === 'entity' ? { ...minimal, fields: { note: packaged('field', document)._hid } } : minimal;
}

/**
 * What the app ships: its bundle, one feature of it, and for every type that carries the key a
 * document of the core and one of the feature. The entity of each unit lists the field of that
 * unit. `returnedToCore` names the types whose document of the feature a later version ships
 * without the key.
 */
function shipped(returnedToCore: ReadonlyArray<string> = []): Array<ServiceConfiguration> {
    const documents = MINIMAL_DOCUMENT_TYPES.flatMap((type) => [
        delivered(type, packaged(type, 'ofCore')),
        delivered(type, returnedToCore.includes(type) ? packaged(type, 'ofFeature') : ofFeature(packaged(type, 'ofFeature'))),
    ]);
    return [
        { _hid: B, type: 'bundle', name: FIXTURE_BUNDLE, label: 'Safety net' },
        ...documents,
        // Last in the package, and still written right after the bundle.
        { _hid: FEATURE, type: 'feature', bundle: B, name: FIXTURE_FEATURE, label: 'Tracking' },
    ];
}

/** `value` for every document of the package, by its title. */
function forEveryDocument<T>(value: (type: string, document: 'ofCore' | 'ofFeature') => T): Named<T> {
    const all: Named<T> = {};
    for (const type of MINIMAL_DOCUMENT_TYPES) {
        all[titleOf(type, 'ofCore')] = value(type, 'ofCore');
        all[titleOf(type, 'ofFeature')] = value(type, 'ofFeature');
    }
    return all;
}


describe('the key feature in the delivery of an app', () => {
    const tree = useDeliveryTree('feature-key-delivery');

    /** What the review says the package would do, per document. The bundle and the feature are named as such. */
    async function verdicts(configurations: Array<ServiceConfiguration>): Promise<Named<string>> {
        const titles = new Map(configurations.map((configuration) => [String(configuration._hid), `${configuration.type} ${String(configuration.name)}`]));
        const changes = await tree.review(configurations, B);
        return Object.fromEntries(changes.map((change) => [titles.get(change.hid) ?? change.hid, change.kind]));
    }

    /** Applies a package and answers the operations that ran, in their order. */
    function apply(configurations: Array<ServiceConfiguration>): Promise<Array<string>> {
        return tree.apply(configurations, APP);
    }

    /** A delivery as an install runs it: the apply, then the reload of every registry. */
    function deliver(configurations: Array<ServiceConfiguration>): Promise<Array<string>> {
        return tree.deliver(configurations, APP);
    }

    /** The key of the document in its yml: its value with its place, or 'no key', or 'no file'. */
    function ymlKey(file: string): Promise<string> {
        return tree.ymlKey(file);
    }

    /** The key of the document as its registry holds it: its value, or 'no key', or 'not held'. */
    function heldKey(type: string, document: 'ofCore' | 'ofFeature'): Promise<unknown> {
        return tree.heldKey(type, { _hid: packaged(type, document)._hid, name: document });
    }

    const KEY_IN_PLACE = `${FEATURE} after bundle`;

    /** What every yml of the package holds for the key, as the first delivery leaves it. */
    function firstYmlKeys(): Named<string> {
        return forEveryDocument((_type, document) => (document === 'ofFeature' ? KEY_IN_PLACE : 'no key'));
    }

    async function ymlKeys(): Promise<Named<string>> {
        const keys: Named<string> = {};
        for (const type of MINIMAL_DOCUMENT_TYPES) {
            keys[titleOf(type, 'ofCore')] = await ymlKey(fileOf(type, 'ofCore'));
            keys[titleOf(type, 'ofFeature')] = await ymlKey(fileOf(type, 'ofFeature'));
        }
        return keys;
    }

    async function heldKeys(): Promise<Named<unknown>> {
        const keys: Named<unknown> = {};
        for (const type of MINIMAL_DOCUMENT_TYPES) {
            keys[titleOf(type, 'ofCore')] = await heldKey(type, 'ofCore');
            keys[titleOf(type, 'ofFeature')] = await heldKey(type, 'ofFeature');
        }
        return keys;
    }

    /** Every file of the package, where the first delivery files it. */
    function firstFiles(): Array<string> {
        return [BUNDLE_FILE, FEATURE_FILE, ...MINIMAL_DOCUMENT_TYPES.flatMap((type) => [fileOf(type, 'ofCore'), fileOf(type, 'ofFeature')])].sort();
    }


    it('the package holds a document of the core and one of the feature for every type that carries the key', () => {
        const carrying = REGISTRY.list().filter(carriesFeatureKey).map((descriptor) => descriptor.type).sort();
        expect(MINIMAL_DOCUMENT_TYPES).toEqual(carrying);
        const withKey = shipped().filter((configuration) => 'feature' in configuration).map((configuration) => `${configuration.type} ${String(configuration.name)}`);
        expect(withKey).toEqual(carrying.map((type) => titleOf(type, 'ofFeature')));
    });

    it('a first delivery creates every object', async () => {
        expect(await verdicts(shipped())).toEqual({
            [`bundle ${FIXTURE_BUNDLE}`]: 'create',
            ...forEveryDocument(() => 'create'),
            [`feature ${FIXTURE_FEATURE}`]: 'create',
        });
    });

    it('a first delivery writes the yml of the feature first, the key on every document of the feature, and files them below its folder', async () => {
        const ran = await apply(shipped());

        // The bundle, then the feature, then every document. A field is docked on its entity after both are there.
        expect(ran.slice(0, 2)).toEqual([`ensureBundle ${FIXTURE_BUNDLE}`, `ensureFeature ${FIXTURE_FEATURE}`]);
        expect(ran.filter((operation) => operation.startsWith('ensureFeature'))).toHaveLength(1);
        expect(ran.filter((operation) => operation.startsWith('ensureFieldInEntity')).map((operation) => operation.split(' · ')[0]))
            .toEqual(['ensureFieldInEntity ofCore', 'ensureFieldInEntity ofFeature']);
        expect([...(await tree.files()).keys()]).toEqual(firstFiles());
        expect(await ymlKeys()).toEqual(firstYmlKeys());
    });

    it('after the reload every document of the feature is held with its key, and its yml still holds it', async () => {
        await deliver(shipped());

        expect(await heldKeys()).toEqual(forEveryDocument((_type, document) => (document === 'ofFeature' ? FEATURE : 'no key')));
        // A load that wrote a document back without the key would show here.
        expect(await ymlKeys()).toEqual(firstYmlKeys());
        expect([...(await tree.files()).keys()]).toEqual(firstFiles());
    });

    it('the same package again is unchanged for every object, runs no operation and writes no file', async () => {
        await deliver(shipped());
        const before = await tree.files();

        expect(await verdicts(shipped())).toEqual({
            [`bundle ${FIXTURE_BUNDLE}`]: 'unchanged',
            ...forEveryDocument(() => 'unchanged'),
            [`feature ${FIXTURE_FEATURE}`]: 'unchanged',
        });
        expect(await deliver(shipped())).toEqual([]);
        expect(await tree.files()).toEqual(before);
    });

    it('a second version that returns documents to the core updates them alone: their key leaves the yml, the file stays, and they are held without it', async () => {
        await deliver(shipped());
        // One document of each kind of writer: the generic one, the one of the entities and the one of the fields.
        const returned = ['entity', 'field', 'menu'];
        const second = shipped(returned);

        expect(await verdicts(second)).toEqual({
            [`bundle ${FIXTURE_BUNDLE}`]: 'unchanged',
            ...forEveryDocument((type, document) => (document === 'ofFeature' && returned.includes(type) ? 'update' : 'unchanged')),
            [`feature ${FIXTURE_FEATURE}`]: 'unchanged',
        });
        expect((await deliver(second)).sort()).toEqual(['ensureEntity ofFeature', 'ensureField ofFeature', 'ensureMenu ofFeature']);

        const withoutTheirKey = forEveryDocument((type, document) => (document === 'ofFeature' && !returned.includes(type) ? KEY_IN_PLACE : 'no key'));
        expect(await ymlKeys()).toEqual(withoutTheirKey);
        // An update is in place: a document that returned to the core still lies below the folder of the feature.
        expect([...(await tree.files()).keys()]).toEqual(firstFiles());
        expect(await heldKeys()).toEqual(forEveryDocument((type, document) => (document === 'ofFeature' && !returned.includes(type) ? FEATURE : 'no key')));
        // And the second version is the state now.
        expect(Object.values(await verdicts(second)).filter((kind) => kind !== 'unchanged')).toEqual([]);
    });
});
