import _ from 'lodash';
import SystemConfigurationService from '../../src/system/configurations/SystemConfigurationService.js';
import type { IValues } from '../../src/system/fields/BaseCollection.js';
import FieldReference from '../../src/system/fields/fields/FieldReference.js';
import type SchemaBase from '../../src/system/schemas/SchemaBase.js';
import ValidationError from '../../src/system/schemas/ValidationError.js';
import { FIXTURE_BUNDLE_HID, FIXTURE_FEATURE_HID, fixtureHid, type FixtureHexName } from '../configTree/configTree.js';

/**
 * @file What the schema of a config type owes the key `feature`, as one check for the schema spec
 * of every type that carries the key: `expectFeatureKeyField(schema, minimalDocument)`.
 *
 * A document of a bundle names the feature it belongs to in `feature`. The schema has to know the
 * key, or a load drops it from the yml. A designer save must never change it, so the field is
 * protected. The check holds a schema to all of it:
 * - a create build keeps a Feature hid, and writes it right after `bundle`;
 * - a build without the key adds no key and no default;
 * - built without defaults, a document equals its input with the key and without it, so a load
 *   writes no yml back;
 * - an update keeps the stored value against a missing key, null, an empty text and another hid;
 * - an update of a document without the key takes a first value. This is no rule of the key. It
 *   is the write-once rule of every protected field: a protected field takes a first value and
 *   keeps it. A first value from a client is a known gap until the designer gets a picker for the
 *   key;
 * - a value that is no hid of a feature throws a ValidationError, on a create and as a first value.
 *
 * Every case that fails gives a line of its own, and the expectation shows all of them at once. A
 * schema without the field gives one line that says how to attach it. A minimal document that
 * cannot show the key is named first, before any check of the schema.
 *
 * The check is for a schema class that attaches the system field `feature`: entity, menu, persona,
 * layout, embedded layout, form, view, display, dashboard, asset type, widget type, field widget,
 * timeline and workflow. A counter declares the key inline as a plain text, as it declares its
 * bundle, and the field family has no schema class. Their specs hold the key in their own way.
 *
 * Call it inside a test, after TestSetup has booted:
 * `expectFeatureKeyField(new MenuSchema(), minimalDocumentOf('menu'))`.
 * The minimal document is a document of the core as a load keeps it: it holds its `_hid` and every
 * other key its schema needs, and no `feature`. `minimalDocumentOf` has one for every type that
 * carries the key, and `ofFeature` puts the key into a document where a writer puts it. The specs
 * of the key at a load and in a delivery build their documents with the two.
 */

const KEY = 'feature';

/** What a minimal document may point to: an entity and a field of the system, and the hex of its own hid. */
interface IMinimalContext {
    entity: string;
    field: string;
    hex: FixtureHexName;
}

/** How the minimal document of a type is made: the prefix of its hid and its keys besides `_hid`, `type`, `bundle`, `name` and `label`. */
interface IMinimalDocument {
    prefix: string;
    keys?: (context: IMinimalContext) => IValues;
}

/**
 * The types that carry the key, each with what its minimal document holds. The keys are what a
 * load keeps as it is, so a load writes the document back for no reason of their own.
 */
const MINIMAL_DOCUMENTS: Readonly<Record<string, IMinimalDocument>> = {
    entity: { prefix: 'Entity', keys: () => ({ fields: {} }) },
    // The action holds its hid, as every menu yml does. The build gives an action without one a hid, and that alone would write the menu back.
    menu: { prefix: 'Menu', keys: ({ hex }) => ({ action: { _hid: fixtureHid('Field_block_619f681c87672b759323153f_custom', hex), custom: 'parcels' } }) },
    // The root menu of the system's default persona.
    persona: { prefix: 'Persona', keys: () => ({ icon: 'inventory', color: 'primary', primaryMenu: 'Menu.6058c25d2b7824c9382005c7' }) },
    layout: { prefix: 'Layout', keys: () => ({ root: { id: 'root-region', layout: 'stack', elements: [{ slot: { id: 'slot-top' } }] } }) },
    layoutEmbedded: { prefix: 'LayoutEmbedded', keys: () => ({ embeddedType: { custom: { url: 'https://example.org/parcels' } } }) },
    form: { prefix: 'Form', keys: ({ entity }) => ({ entity }) },
    view: { prefix: 'View', keys: ({ entity }) => ({ entity }) },
    display: { prefix: 'Display', keys: ({ entity }) => ({ entity }) },
    dashboard: { prefix: 'Dashboard' },
    // With its `fields` map. The build adds an empty one, and that alone would write the asset type back.
    assetType: { prefix: 'AssetType', keys: () => ({ allowed: { extensions: ['pdf'] }, fields: {} }) },
    fieldWidgetType: {
        prefix: 'FieldWidgetType',
        keys: () => ({ widgetType: 'input', forFieldsOf: 'Field__string', source: { app: fixtureHid('App', 'app'), entry: 'widgets/parcels.js', export: 'parcels' } }),
    },
    // A code widget type of string fields, for the system description field.
    fieldWidget: { prefix: 'FieldWidget', keys: ({ field }) => ({ widgetType: 'FieldWidgetType.61e53d8783cb2a7fa58547c1', forField: field }) },
    timeline: { prefix: 'Timeline', keys: ({ entity }) => ({ target: entity }) },
    workflow: { prefix: 'Workflow' },
    counter: { prefix: 'Counter' },
    field: { prefix: 'Field__string' },
};

/** The types `minimalDocumentOf` has a document of: every type that carries the key, sorted. */
export const MINIMAL_DOCUMENT_TYPES: ReadonlyArray<string> = Object.keys(MINIMAL_DOCUMENTS).sort();

/** What tells two minimal documents of one type apart. */
export interface IMinimalDocumentOptions {
    /** Default `probe`. */
    name?: string;
    /** The fixture hex of its hid. Default `anyDoc`. */
    hex?: FixtureHexName;
    /** The hid of its bundle. Default the fixture bundle. */
    bundle?: string;
}

/**
 * A document of the core of a type that carries the key, as a load keeps it: with its `_hid` and
 * every key its schema needs, and nothing a build would add or drop. Call it after TestSetup has
 * booted, because a form, a view, a display, a timeline and a field widget point to a document of
 * the system.
 */
export function minimalDocumentOf(type: string, options: IMinimalDocumentOptions = {}): IValues {
    const minimal = MINIMAL_DOCUMENTS[type];
    if (!minimal) {
        throw new Error(`minimalDocumentOf: test/configTypes/featureKeyField.ts holds no minimal document of "${type}"`);
    }
    const { name = 'probe', hex = 'anyDoc', bundle = FIXTURE_BUNDLE_HID } = options;
    const system = SystemConfigurationService.getInstance();
    const keys = minimal.keys?.({ entity: system.getHid('entity', 'system', 'users'), field: system.getHid('field', 'system', 'description'), hex }) ?? {};
    const identity = { _hid: fixtureHid(minimal.prefix, hex), type };
    // A field yml names its field type right after its type, as its writer files it.
    return { ...identity, ...(type === 'field' ? { fieldType: 'string' } : {}), bundle, name, label: _.upperFirst(name), ...keys };
}

/** A copy of a document with the key `feature` right after `bundle`, where a writer puts it on a create. */
export function ofFeature(document: IValues, feature: unknown = FIXTURE_FEATURE_HID): IValues {
    const copy: IValues = {};
    for (const [key, value] of Object.entries(document)) {
        if (key !== KEY) {
            copy[key] = value;
        }
        if (key === 'bundle') {
            copy[KEY] = feature;
        }
    }
    if (!(KEY in copy)) {
        throw new Error('ofFeature: the document has no key "bundle" to put the key "feature" after');
    }
    return copy;
}

/** The feature a document of the checks belongs to, and another one a save may send. */
const FEATURE = FIXTURE_FEATURE_HID;
const OTHER_FEATURE = fixtureHid('Feature', 'featureSibling');

/** Values that are no hid of a feature: a name and a hid that is too short. */
const NO_FEATURE_HIDS: ReadonlyArray<string> = ['tracking', 'Feature.6b0c'];

/** What an update may send for a document that holds the key. None of it may change the stored value. */
const UPDATES: ReadonlyArray<[title: string, change: (document: IValues) => IValues]> = [
    ['no key', (document) => ({ ...document })],
    ['null', (document) => ({ ...document, [KEY]: null })],
    ['an empty text', (document) => ({ ...document, [KEY]: '' })],
    ['another Feature hid', (document) => ({ ...document, [KEY]: OTHER_FEATURE })],
];

type Built = { values: IValues } | { error: unknown };

/** A build that answers its values or its error. */
function build(schema: SchemaBase, data: IValues, before?: IValues, withoutDefaults: boolean = false): Built {
    try {
        return { values: schema.build(data, before, withoutDefaults ? { applyDefaults: false } : undefined).cloneValues() };
    } catch (error) {
        return { error };
    }
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** A value as a line shows it. */
function shown(value: unknown): string {
    return value === undefined ? 'undefined' : JSON.stringify(value);
}

/** The keys two documents differ in, quoted. */
function differingKeys(a: IValues, b: IValues): string {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => !_.isEqual(a[key], b[key]));
    return keys.map((key) => `"${key}"`).join(', ');
}

/** What the field is, for the line that says it is no reference to a Feature. */
function describedField(schema: SchemaBase): string {
    const field = schema.fields[KEY];
    const fieldType = String(field.values.fieldType);
    return field instanceof FieldReference ? `a ${fieldType} field to "${field.referenceTo}"` : `a ${fieldType} field`;
}

/** Why the minimal document cannot show what the schema does with the key. Empty when it can. */
function documentProblems(schema: SchemaBase, document: IValues): Array<string> {
    if (KEY in document) {
        return [`the minimal document holds the key "${KEY}" itself: hand over a document of the core, the check adds the key`];
    }
    const kept = build(schema, document, undefined, true);
    if ('error' in kept) {
        // A required field `feature` refuses every document of the core. That is the schema's fault, not the document's.
        if (schema.fields[KEY] && kept.error instanceof ValidationError && kept.error.path.includes(KEY)) {
            return [];
        }
        return [`the minimal document does not build: ${messageOf(kept.error)}`];
    }
    // A default the schema gives the key is the schema's fault as well, so the key is left out here.
    const differing = differingKeys(_.omit(kept.values, KEY), document);
    if (differing) {
        return [
            `the minimal document is not what a load keeps: built without defaults it differs in ${differing}. Give it every key the schema makes by itself (an _hid) and no key the schema drops. `
            + 'Else every load writes its yml back, and the checks of the key could not tell why',
        ];
    }
    return [];
}

/**
 * Everything the schema gets wrong about the key `feature`, one line per case. Empty when the
 * schema does all it owes the key. See the file comment for the cases.
 */
export function featureKeyFieldProblems(schema: SchemaBase, minimalDocument: IValues): Array<string> {
    const premises = documentProblems(schema, minimalDocument);
    if (premises.length) {
        return premises;
    }
    if (!schema.fields[KEY]) {
        return [
            `the schema "${schema.name}" has no field "${KEY}": a load drops the key from the yml and from the held document. Attach the system field right after "bundle": `
            + `this.setField("${KEY}", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "${KEY}")))`,
        ];
    }

    const problems: Array<string> = [];
    const field = schema.fields[KEY];
    if (!(field instanceof FieldReference) || field.referenceTo !== 'Feature') {
        problems.push(`the field "${KEY}" is no reference to a Feature (it is ${describedField(schema)}): use the system field "${KEY}"`);
    }
    const ofFeature: IValues = { ...minimalDocument, [KEY]: FEATURE };

    // A create build keeps a Feature hid, right after `bundle`.
    const created = build(schema, ofFeature);
    if ('error' in created) {
        problems.push(`a create build with a Feature hid throws: ${messageOf(created.error)}`);
    } else if (created.values[KEY] !== FEATURE) {
        problems.push(`a create build does not keep a Feature hid: "${KEY}" is ${shown(created.values[KEY])}, not "${FEATURE}"`);
    } else {
        const keys = Object.keys(created.values);
        const previous = keys[keys.indexOf(KEY) - 1];
        if (previous !== 'bundle') {
            problems.push(`a build writes "${KEY}" after "${previous}", not right after "bundle": attach the field right after the field "bundle", so a yml holds the key there`);
        }
    }

    // A build without the key adds no key and no default.
    const ofCore = build(schema, minimalDocument);
    if ('error' in ofCore) {
        problems.push(`a build without the key throws: ${messageOf(ofCore.error)}. The field has to be optional`);
    } else if (KEY in ofCore.values) {
        problems.push(`a build without the key adds one: "${KEY}" is ${shown(ofCore.values[KEY])}. The field has to be optional and without a default`);
    }

    // Built without defaults a document equals its input, so a load writes no yml back.
    const keptCore = build(schema, minimalDocument, undefined, true);
    if ('error' in keptCore) {
        problems.push(`a build without defaults refuses a document without the key: ${messageOf(keptCore.error)}. A load would keep every document of the core out of its registry`);
    } else if (!_.isEqual(keptCore.values, minimalDocument)) {
        problems.push(`a build without defaults changes a document without the key (it differs in ${differingKeys(keptCore.values, minimalDocument)}): every load would write its yml back`);
    }
    const keptOfFeature = build(schema, ofFeature, undefined, true);
    if ('error' in keptOfFeature) {
        problems.push(`a build without defaults refuses a document that holds the key: ${messageOf(keptOfFeature.error)}. A load would keep the document out of its registry`);
    } else if (!_.isEqual(keptOfFeature.values, ofFeature)) {
        problems.push(`a build without defaults changes a document that holds the key (it differs in ${differingKeys(keptOfFeature.values, ofFeature)}): every load would write its yml back`);
    }

    // An update keeps the stored value, whatever the save sends.
    if ('values' in created && created.values[KEY] === FEATURE) {
        for (const [title, change] of UPDATES) {
            const updated = build(schema, change(minimalDocument), created.values);
            if ('error' in updated) {
                problems.push(`an update that sends ${title} throws: ${messageOf(updated.error)}. It has to keep the stored value`);
            } else if (updated.values[KEY] !== FEATURE) {
                problems.push(`an update that sends ${title} does not keep the stored value: "${KEY}" is ${shown(updated.values[KEY])}, not "${FEATURE}". The field has to be protected`);
            }
        }
    }

    // An update of a document without the key takes a first value. This is no rule of the key. It
    // is the write-once rule of every protected field: a protected field takes a first value and
    // keeps it. A first value from a client is a known gap until the designer gets a picker for
    // the key.
    const stored = 'values' in ofCore ? _.omit(ofCore.values, KEY) : undefined;
    if (!stored) {
        problems.push('an update of a document without the key cannot be checked: no document without the key builds');
    } else {
        const first = build(schema, ofFeature, stored);
        if ('error' in first) {
            problems.push(`an update of a document without the key throws for a first value: ${messageOf(first.error)}`);
        } else if (first.values[KEY] !== FEATURE) {
            problems.push(
                `an update of a document without the key does not take a first value: "${KEY}" is ${shown(first.values[KEY])}, not "${FEATURE}". `
                + 'A protected field is written once: it takes a first value and keeps it. A first value from a client is a known gap (it shows in the held document until the next reload, never in the yml), no rule of the key',
            );
        }
    }

    // A value that is no hid of a feature is refused, on a create and as a first value.
    problems.push(...refusalProblems(schema, 'a create build', NO_FEATURE_HIDS, minimalDocument));
    if (stored) {
        // One value is enough here: it is the same check of the field, on another path of the build.
        problems.push(...refusalProblems(schema, 'an update of a document without the key', NO_FEATURE_HIDS.slice(0, 1), minimalDocument, stored));
    }
    return problems;
}

/** The lines of the values a build takes although they are no hid of a feature, or refuses with another error. */
function refusalProblems(schema: SchemaBase, title: string, values: ReadonlyArray<string>, document: IValues, before?: IValues): Array<string> {
    const problems: Array<string> = [];
    for (const value of values) {
        const built = build(schema, { ...document, [KEY]: value }, before);
        if ('values' in built) {
            problems.push(`${title} takes ${shown(value)}, which is no hid of a feature: it has to throw a ValidationError`);
        } else if (!(built.error instanceof ValidationError)) {
            const name = built.error instanceof Error ? built.error.name : typeof built.error;
            problems.push(`${title} with ${shown(value)} throws ${name}, not a ValidationError: ${messageOf(built.error)}`);
        }
    }
    return problems;
}

/**
 * The check of a schema for the key `feature`: the schema spec of every type that carries the key
 * calls it with its schema and a minimal document of the core. It fails with every line of
 * `featureKeyFieldProblems`.
 */
export function expectFeatureKeyField(schema: SchemaBase, minimalDocument: IValues): void {
    expect(featureKeyFieldProblems(schema, minimalDocument)).toEqual([]);
}
