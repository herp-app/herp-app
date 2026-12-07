import { jest } from '@jest/globals';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import type { IMigrationOperationParams, MigrationAction } from 'herp-types';
import {
    ConfigTree, FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID, FIXTURE_FEATURE_FILE, FIXTURE_FEATURE_FOLDER, FIXTURE_FEATURE_PATH, fixtureHid, renderChanges,
    type FixtureHexName, type TreeFiles,
} from '../../../../test/configTree/configTree.js';
import { expectGolden, expectSameAsGolden } from '../../../../test/configTree/golden.js';
import ConfigMigrationAdapter from '../../migrations/ConfigMigrationAdapter.js';
import type { MigrationActionMethods } from '../../migrations/MigrationAdapter.js';

/**
 * @file Characterization ("golden") tests of the migration writers of the config type
 * registry. For every config type it runs representative operations — create,
 * update with changed and cleared keys, the unchanged update, removal, comments and key order in
 * a hand-written yml, multi-document files (also with a same-named document of another bundle, which
 * pins the identifier list writeFile replaces by), long and multi-line text (which pins the dump
 * options), a delivered bundleHid, soft-deleted documents, an update that sends one key and no
 * label, a delivered hid that differs from the stored one, the error paths — through the
 * production dispatch (MigrationExecutor → ConfigMigrationAdapter) and compares the exact yml
 * bytes and paths, plus what changeKind answers before and after, with `goldens/<type>.golden.txt`.
 * An empty-value matrix per key locks the create/update/changeKind rules. The generic writers must
 * reproduce all of it byte for byte. A sweep runs every scenario from a migration file and proves
 * that no writer copies the executor's `_sourcePath` into a yml. Every type is a built-in config
 * type, so its scenarios and matrix run through ConfigMigrationAdapter.run and the generic
 * operations. The goldens were first recorded from the old hand-written writers, and the generic
 * operations must render them unchanged. Counter and Feature never had a hand-written writer.
 * `counter.golden.txt` and `feature.golden.txt` lock what their built-in descriptors write through
 * the generic operations. A new feature is filed in a folder of its own. A feature is written back
 * by its bundle too, so its golden shows a namesake of another bundle left alone.
 * Translation, Bundle, Entity and Field are built in through hooks into their writers, which `run`
 * reaches; the adapter has no method named like their ensure and remove.
 * The last four scenarios of every document type, of the entity and of the field lock the key
 * `feature`, each on a tree that holds the yml of the fixture feature: a create files the document
 * below the folder of the feature with the key right after `bundle`, an update sets the key in
 * place, an owner that sends no key deletes it, and an update without a delivery and without the
 * key keeps it. A feature itself carries no such key, so its golden has no such scenarios. The
 * matrix leaves the key out: it reads one fixed path.
 * Goldens are (re)written with HERP_UPDATE_GOLDENS=1.
 */

const ENTITY = fixtureHid('Entity', 'entity');
const FIELD = fixtureHid('Field__string', 'field');
const LAYOUT = fixtureHid('Layout', 'layout');
const MENU = fixtureHid('Menu', 'menu');
const PARENT_MENU = fixtureHid('Menu', 'parentMenu');
const VIEW = fixtureHid('View', 'view');
const DISPLAY = fixtureHid('Display', 'display');
const APP = fixtureHid('App', 'app');
const USER = fixtureHid('Content__system__users', 'user');
const SECOND_BUNDLE = fixtureHid('Bundle', 'secondBundle');
const FEATURE = fixtureHid('Feature', 'feature');
const FEATURE_SIBLING = fixtureHid('Feature', 'featureSibling');

type Values = Record<string, unknown>;

/**
 * Text that only the dump options decide how to write: js-yaml folds a line longer than 80
 * characters at a space (`>-`) and writes a multi-line value as a block scalar. A writer that
 * dumps with other options (`lineWidth`, a style) changes exactly these bytes and nothing else.
 */
const LONG_TEXT = 'A label long enough that js-yaml folds it: a yml line is cut at eighty characters, at a space, unless the writer says otherwise';
const MULTI_LINE_TEXT = 'A note kept over several lines,\nwhose second line runs past the eighty characters js-yaml allows on one line before it folds the value\nand a third.';

interface Scenario {
    title: string;
    seed?: TreeFiles;
    action: MigrationAction;
    params: IMigrationOperationParams;
    /** The migration file the operation is read from (tree-relative); none = an app delivery. */
    sourcePath?: string;
}

/** A document type written by the generic-looking `ensure<Type>` / `remove<Type>` pair. */
interface DocTypeCase {
    type: string;
    prefix: string;
    ensure: MigrationAction;
    remove: MigrationAction;
    /** Folder below the bundle the create path writes to. */
    folder: string;
    doc: FixtureHexName;
    sibling: FixtureHexName;
    /** Every key the type knows (schema ∪ writer), with realistic values. */
    full: Values;
    /** What a designer save sends: changed values, at least one cleared key. */
    changed: Values;
    /** The remove writer unlinks the file instead of soft-deleting the document. */
    removeUnlinks?: true;
    /** The update picks the document to replace by its bundle too, so a namesake of another bundle stays. */
    writesBackByBundle?: true;
    /** The type carries no key `feature` (its descriptor says `featureKey: false`), so it gets no scenarios of that key. */
    noFeatureKey?: true;
}

const DOC_TYPES: Array<DocTypeCase> = [
    {
        type: 'timeline', prefix: 'Timeline', ensure: 'ensureTimeline', remove: 'removeTimeline', folder: 'timelines',
        doc: 'timeline', sibling: 'timelineSibling',
        full: {
            description: 'Everything that happened to a parcel', target: ENTITY, sources: { versions: true, comments: true }, actions: [MENU],
            pageSize: 50, collapseThreshold: 4, collapseVisibleBefore: 1, collapseVisibleAfter: 1,
        },
        changed: { label: 'Parcel feed', description: '', sources: { versions: true }, actions: [], pageSize: 20 },
    },
    {
        type: 'form', prefix: 'Form', ensure: 'ensureForm', remove: 'removeForm', folder: 'forms',
        doc: 'formDoc', sibling: 'formSibling',
        full: {
            description: 'Edit a parcel', headerTitle: '{{values.name}}', entity: ENTITY, layouts: [LAYOUT], actions: [MENU],
            actionLayout: LAYOUT, contextSchema: { customer: { fieldType: 'reference' } },
        },
        changed: { label: 'Parcel', headerTitle: 'Parcel', layouts: [], contextSchema: {} },
    },
    {
        type: 'view', prefix: 'View', ensure: 'ensureView', remove: 'removeView', folder: 'views',
        doc: 'viewDoc', sibling: 'viewSibling',
        full: {
            description: 'All parcels', entity: ENTITY, viewType: { table: { columns: [{ field: FIELD }] } }, actions: [MENU],
            defaultFilter: { status: 'open' }, defaultSort: { createdAt: -1 }, defaultLimit: 25,
            predefinedFilters: [{ label: 'Open', filter: { status: 'open' } }],
        },
        changed: { label: 'Parcels', defaultFilter: '', defaultLimit: 50, predefinedFilters: [] },
    },
    {
        type: 'display', prefix: 'Display', ensure: 'ensureDisplay', remove: 'removeDisplay', folder: 'displays',
        doc: 'displayDoc', sibling: 'displaySibling',
        full: {
            description: 'A parcel', headerTitle: '{{values.name}}', entity: ENTITY,
            layouts: [LAYOUT], actions: [MENU], contextSchema: { customer: { fieldType: 'reference' } },
        },
        changed: { label: 'Parcel', headerTitle: '{{values.label}}', contextSchema: null },
    },
    {
        type: 'dashboard', prefix: 'Dashboard', ensure: 'ensureDashboard', remove: 'removeDashboard', folder: 'dashboards',
        doc: 'dashboard', sibling: 'dashboardSibling',
        full: { description: 'Parcels at a glance', layouts: [LAYOUT] },
        changed: { label: 'Overview', description: null },
    },
    {
        type: 'menu', prefix: 'Menu', ensure: 'ensureMenu', remove: 'removeMenu', folder: 'menus',
        doc: 'menuDoc', sibling: 'menuSibling',
        full: {
            tabLabel: 'Parcels', icon: 'local_shipping', parent: PARENT_MENU, weight: 3, action: { link: VIEW },
            hiddenInLeftSidebar: true, tooltip: 'All parcels', prefill: [{ field: 'status', source: 'open' }],
        },
        changed: { label: 'Shipments', weight: 0, hiddenInLeftSidebar: false, tooltip: '', prefill: [{ field: 'status', source: 'closed' }] },
    },
    {
        type: 'persona', prefix: 'Persona', ensure: 'ensurePersona', remove: 'removePersona', folder: 'personas',
        doc: 'persona', sibling: 'personaSibling',
        full: { description: 'Ships parcels', icon: 'person', color: '#3366ff', primaryMenu: MENU, weight: 2 },
        changed: { label: 'Shipper', description: 'Ships and tracks parcels', color: '', weight: 5 },
    },
    {
        type: 'layout', prefix: 'Layout', ensure: 'ensureLayout', remove: 'removeLayout', folder: 'layouts',
        doc: 'layoutDoc', sibling: 'layoutSibling',
        full: { root: { direction: 'row', elements: [{ field: FIELD }] }, template: true },
        changed: { label: 'Parcel layout', root: { direction: 'column', elements: [] }, template: false },
        removeUnlinks: true,
    },
    {
        type: 'layoutEmbedded', prefix: 'LayoutEmbedded', ensure: 'ensureLayoutEmbedded', remove: 'removeLayoutEmbedded', folder: 'layouts',
        doc: 'layoutEmbedded', sibling: 'layoutEmbeddedSibling',
        full: { description: 'Trigger actions', embeddedType: { app: { app: APP, endpoint: 'ui/actions' } } },
        changed: { label: 'Actions', description: '' },
        removeUnlinks: true,
    },
    {
        type: 'fieldWidget', prefix: 'FieldWidget', ensure: 'ensureFieldWidget', remove: 'removeFieldWidget', folder: 'fieldWidgets',
        doc: 'fieldWidget', sibling: 'fieldWidgetSibling',
        full: { description: 'Weight in kg', widgetType: 'input', forField: FIELD, configuration: { unit: 'kg' } },
        changed: { label: 'Weight', configuration: {} },
    },
    {
        type: 'fieldWidgetType', prefix: 'FieldWidgetType', ensure: 'ensureFieldWidgetType', remove: 'removeFieldWidgetType', folder: 'fieldWidgetTypes',
        doc: 'fieldWidgetType', sibling: 'fieldWidgetTypeSibling',
        full: {
            description: 'Price of a position', widgetType: 'input', forFieldsOf: 'Field__document',
            configurationSchema: { currency: { fieldType: 'string' } }, exampleConfiguration: { currency: 'EUR' }, multiple: true,
            systemOnly: false, source: { app: APP, entry: 'widgets/price.js', export: 'priceInput' }, frame: { height: 120 },
        },
        changed: { label: 'Price', description: null, multiple: false, source: '' },
        removeUnlinks: true,
    },
    {
        type: 'assetType', prefix: 'AssetType', ensure: 'ensureAssetType', remove: 'removeAssetType', folder: 'assetTypes',
        doc: 'assetType', sibling: 'assetTypeSibling',
        full: {
            description: 'Delivery notes', allowed: { extensions: ['pdf'] }, fields: { approvalDate: FIELD },
            viewer: { internal: { kind: 'pdf' } }, previewService: { app: APP }, constraints: { maxSize: 1048576 },
            versioning: { mode: 'lastN', keep: 15 },
        },
        changed: { label: 'Notes', allowed: { extensions: ['pdf', 'eps'] }, viewer: '', constraints: {} },
    },
    {
        type: 'workflow', prefix: 'Workflow', ensure: 'ensureWorkflow', remove: 'removeWorkflow', folder: 'workflows',
        doc: 'workflow', sibling: 'workflowSibling',
        full: {
            description: 'Notify on shipment', icon: 'bolt', debug: true, disabled: false, concurrency: 1, timeout: 60, runAs: USER,
            nodes: [{ id: 'start', type: 'contentEvent' }], edges: [{ from: 'start', to: 'end' }],
        },
        changed: { label: 'Notify', debug: false, nodes: [], timeout: 120 },
    },
    // Counter never had a hand-written writer. Its golden locks the generic writer of the built-in descriptor.
    {
        type: 'counter', prefix: 'Counter', ensure: 'ensureCounter', remove: 'removeCounter', folder: 'counters',
        doc: 'counter', sibling: 'counterSibling',
        full: { period: 'week', start: 1000, kind: 'serial' },
        changed: { label: 'Order number', period: null, start: 5000 },
    },
    // Feature never had a hand-written writer either. A new one lies in a folder of its own below `features`.
    {
        type: 'feature', prefix: 'Feature', ensure: 'ensureFeature', remove: 'removeFeature', folder: 'features/probe',
        doc: 'feature', sibling: 'featureSibling',
        full: {
            description: 'Supplier prices and delivery times per variant', enabledByDefault: true,
            requires: [{ bundle: SECOND_BUNDLE, label: 'Parcels' }, { bundle: FIXTURE_BUNDLE_HID, feature: FEATURE_SIBLING }],
        },
        changed: { label: 'Supplier data', description: '', enabledByDefault: false, requires: [] },
        removeUnlinks: true,
        writesBackByBundle: true,
        noFeatureKey: true,
    },
];


// ── rendering ─────────────────────────────────────────────────────────

const HEADER = [
    '# Golden of the {what} as they are today, run through MigrationExecutor → ConfigMigrationAdapter.',
    '# The generic config writers must write exactly these bytes. Per scenario: the operation and its',
    '# params, changeKind before · result · changeKind after, then every file the operation created (+),',
    '# changed (~) or deleted (-), verbatim between ~~~ fences. Hids a writer generated read',
    '# <Prefix>.<generated>.',
].join('\n');

function header(what: string): string {
    return HEADER.replace('{what}', what);
}

async function renderScenario(scenario: Scenario): Promise<string> {
    const tree = await ConfigTree.create(scenario.seed);
    try {
        const before = await tree.snapshot();
        const kindBefore = await tree.classify(scenario.action, scenario.params);
        const result = await tree.apply(scenario.action, scenario.params, scenario.sourcePath);
        const kindAfter = await tree.classify(scenario.action, scenario.params);
        const after = await tree.snapshot();
        return [
            `## ${scenario.title}`,
            `${scenario.action} ${JSON.stringify(scenario.params)}${scenario.sourcePath ? ` from ${scenario.sourcePath}` : ''}`,
            `changeKind before: ${kindBefore} · result: ${result} · changeKind after: ${kindAfter}`,
            renderChanges(before, after, (text) => tree.mask(text)),
        ].join('\n');
    } finally {
        await tree.dispose();
    }
}

async function renderScenarios(scenarios: Array<Scenario>): Promise<Array<string>> {
    const sections: Array<string> = [];
    for (const scenario of scenarios) {
        sections.push(await renderScenario(scenario));
    }
    return sections;
}


// ── the empty-value matrix ────────────────────────────────────────────

/** The empty shapes a designer payload or a delivery can carry, and one plain value as the control. */
const EMPTIES: Array<[string, unknown]> = [['null', null], ['""', ''], ['0', 0], ['false', false], ['[]', []], ['{}', {}], ['"v"', 'v']];

interface MatrixSubject {
    ensure: MigrationAction;
    /** The params that find the document (name/bundle/bundleHid, or the field's hid). */
    identity: IMigrationOperationParams;
    /** Extra params of the create path (the delivered hid). */
    create: IMigrationOperationParams;
    /** Where the document lives and is created, relative to the tree. */
    file: string;
    /** The stored document, with `extra` keys on top. */
    document: (extra: Values) => string;
    keys: Array<string>;
    /** The yml key a param lands in, when it differs (field `default` → `defaultValue`). */
    storedKey?: (key: string) => string;
}

function documentOf(raw: string | undefined, file: string): Values {
    if (raw === undefined) {
        return {};
    }
    const documents = yaml.loadAll(raw) as Array<Values>;
    if (documents.length !== 1) {
        throw new Error(`${file}: expected one document, found ${documents.length}`);
    }
    return documents[0] ?? {};
}

function cell(stored: Values, key: string, given: unknown): string {
    if (!(key in stored)) {
        return '-';
    }
    if (_.isEqual(stored[key], given)) {
        return 'W';
    }
    if (stored[key] === 'old') {
        return 'K';
    }
    return `=${JSON.stringify(stored[key])}`;
}

function kindCell(kind: string): string {
    return kind === 'update' ? 'u' : kind === 'unchanged' ? '=' : kind === 'create' ? 'c' : kind;
}

function renderTable(title: string, rows: Array<[string, Array<string>]>): string {
    const head: [string, Array<string>] = ['key', EMPTIES.map(([label]) => label)];
    const all = [head, ...rows];
    const keyWidth = Math.max(...all.map(([key]) => key.length)) + 2;
    const widths = EMPTIES.map((_empty, index) => Math.max(...all.map(([, cells]) => cells[index].length)) + 2);
    const line = ([key, cells]: [string, Array<string>]): string => (
        key.padEnd(keyWidth) + cells.map((value, index) => value.padEnd(widths[index])).join('')
    ).trimEnd();
    return [`### ${title}`, ...all.map(line)].join('\n');
}

/**
 * Per key and empty shape: what create writes, what an update over a stored `"old"` leaves, and
 * what changeKind says for a document without the key and for one holding `"old"`.
 */
async function renderMatrix(subject: MatrixSubject): Promise<string> {
    const stored = subject.storedKey ?? ((key: string) => key);
    const created: Array<[string, Array<string>]> = [];
    const updated: Array<[string, Array<string>]> = [];
    const kindAbsent: Array<[string, Array<string>]> = [];
    const kindPresent: Array<[string, Array<string>]> = [];
    const tree = await ConfigTree.create();
    try {
        for (const key of subject.keys) {
            const createCells: Array<string> = [];
            const updateCells: Array<string> = [];
            const absentCells: Array<string> = [];
            const presentCells: Array<string> = [];
            for (const [, value] of EMPTIES) {
                const params: IMigrationOperationParams = { ...subject.identity, [key]: value };

                await tree.remove(subject.file);
                const createResult = await tree.apply(subject.ensure, { ...subject.create, ...params });
                createCells.push(createResult === 'ok' ? cell(documentOf(await tree.read(subject.file), subject.file), stored(key), value) : 'E');

                // `undefined` drops the key from the dump — also `label`, which every stored document has.
                await tree.write({ [subject.file]: subject.document({ [stored(key)]: undefined }) });
                absentCells.push(kindCell(await tree.classify(subject.ensure, params)));

                await tree.write({ [subject.file]: subject.document({ [stored(key)]: 'old' }) });
                presentCells.push(kindCell(await tree.classify(subject.ensure, params)));
                const updateResult = await tree.apply(subject.ensure, params);
                updateCells.push(updateResult === 'ok' ? cell(documentOf(await tree.read(subject.file), subject.file), stored(key), value) : 'E');
            }
            created.push([key, createCells]);
            updated.push([key, updateCells]);
            kindAbsent.push([key, absentCells]);
            kindPresent.push([key, presentCells]);
        }
    } finally {
        await tree.dispose();
    }
    return [
        '## empty-value matrix',
        'W written as given · - not written / deleted · K kept the stored "old" · =x written as x · E error',
        'changeKind: u update · = unchanged · c create',
        renderTable('create: a new document whose params carry only this key', created),
        renderTable('update: a stored document holding "old" under this key', updated),
        renderTable('changeKind: stored document without the key', kindAbsent),
        renderTable('changeKind: stored document holding "old" under the key', kindPresent),
    ].join('\n\n');
}


// ── document types ────────────────────────────────────────────────────

function ownFile(c: DocTypeCase): string {
    return `${FIXTURE_BUNDLE}/${c.folder}/probe.${c.type}.yml`;
}

function dumpKeys(values: Values): string {
    return Object.keys(values).length ? yaml.dump(values).trimEnd() : '';
}

/** The document as an operator keeps it: comments, `type` before `_hid`, keys in reverse, an operator key. */
function handWritten(c: DocTypeCase, extra: Values = {}): string {
    const reversed = Object.fromEntries(Object.entries(c.full).reverse());
    return [
        `# A ${c.type} kept by hand — comments and key order are the operator's.`,
        `type: ${c.type}`,
        `_hid: ${fixtureHid(c.prefix, c.doc)}`,
        `bundle: ${FIXTURE_BUNDLE_HID}`,
        'name: probe',
        'label: Probe # an inline comment',
        dumpKeys({ ...reversed, ...extra }),
        'x-operator-note: a key no schema knows',
        '',
    ].filter((line, index, lines) => line !== '' || index === lines.length - 1).join('\n');
}

function neighbour(type: 'menu' | 'view'): string {
    const hid = type === 'menu' ? fixtureHid('Menu', 'neighbourMenu') : fixtureHid('View', 'neighbourView');
    return yaml.dump({ _hid: hid, type, bundle: FIXTURE_BUNDLE_HID, name: 'neighbour', label: 'Neighbour' });
}

/** A hand-written multi-document file: a menu, the document under test, a sibling of its type. */
function sharedFile(c: DocTypeCase): string {
    const sibling = { _hid: fixtureHid(c.prefix, c.sibling), type: c.type, bundle: FIXTURE_BUNDLE_HID, name: 'sibling', label: 'Sibling' };
    return [
        '# Several documents in one file, as his keeps a view with its menus.',
        neighbour('menu').trimEnd(),
        '---',
        handWritten(c).trimEnd(),
        '---',
        yaml.dump(sibling).trimEnd(),
        '',
    ].join('\n');
}

/**
 * A multi-document file where a document of the same type and name, but of another bundle, comes
 * before the document under test. The writers find the document by type + name + bundle, but
 * FileAdapter.writeFile picks the document to replace by the writer's identifier list — for the
 * document types `['name', 'type']`, so the first namesake is the one replaced. Locks that list.
 * A feature is written back by `['bundle', 'name', 'type']`, so its namesake stays as it is.
 */
function sharedFileWithNamesake(c: DocTypeCase): string {
    const namesake = { _hid: fixtureHid(c.prefix, c.sibling), type: c.type, bundle: fixtureHid('Bundle', 'secondBundle'), name: 'probe', label: 'Namesake of another bundle' };
    return [
        '# A same-named document of another bundle comes first.',
        neighbour('menu').trimEnd(),
        '---',
        yaml.dump(namesake).trimEnd(),
        '---',
        handWritten(c).trimEnd(),
        '',
    ].join('\n');
}

const SHARED_FILE = `${FIXTURE_BUNDLE}/shared/shared.yml`;

/** The yml of the fixture feature, for a seed: a create finds the folder of a feature by this file. */
const FEATURE_SEED: TreeFiles = { [FIXTURE_FEATURE_PATH]: FIXTURE_FEATURE_FILE };

/** The folder of the bundle that a document of the fixture feature lies below. */
const FEATURE_ROOT = `${FIXTURE_BUNDLE}/${FIXTURE_FEATURE_FOLDER}`;

/** Where a document of the fixture feature lies: the type folder below the folder of the feature. */
function fileInFeature(c: DocTypeCase): string {
    return `${FEATURE_ROOT}/${c.folder}/probe.${c.type}.yml`;
}

/**
 * The scenarios of the key `feature`, each on a tree that holds the yml of the fixture feature.
 * They come last, so a golden recorded before them only grows.
 */
function featureKeyScenarios(c: DocTypeCase): Array<Scenario> {
    if (c.noFeatureKey) {
        return [];
    }
    const hid = fixtureHid(c.prefix, c.doc);
    const identity: IMigrationOperationParams = { name: 'probe', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID };
    const ofFeature = { ...FEATURE_SEED, [fileInFeature(c)]: handWritten(c, { feature: FEATURE }) };
    return [
        {
            title: 'create: a document of a feature — filed below the folder of the feature, the key right after the bundle',
            seed: FEATURE_SEED,
            action: c.ensure, params: { _hid: hid, ...identity, feature: FEATURE, label: 'Probe' },
        },
        {
            title: 'update: a feature sent to a document of the core — the key is set in place, after the stored keys, and the file stays where it lies',
            seed: { ...FEATURE_SEED, [ownFile(c)]: handWritten(c) },
            action: c.ensure, params: { ...identity, feature: FEATURE },
        },
        {
            title: 'update as owner without a feature — the document goes back to the core: the key is deleted, the file stays where it lies',
            seed: ofFeature,
            action: c.ensure, params: { ...identity, delivery: 'owner' },
        },
        {
            title: 'update without a delivery and without a feature — the key is kept',
            seed: ofFeature,
            action: c.ensure, params: { ...identity, label: 'Probe of the feature' },
        },
    ];
}

function docScenarios(c: DocTypeCase): Array<Scenario> {
    const hid = fixtureHid(c.prefix, c.doc);
    const identity: IMigrationOperationParams = { name: 'probe', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID };
    return [
        {
            title: 'create: every key, delivered hid and label',
            action: c.ensure, params: { _hid: hid, ...identity, label: 'Probe', ...c.full },
        },
        {
            title: 'create: minimal — no hid, no label, bundle looked up by name',
            action: c.ensure, params: { name: 'probe', bundle: FIXTURE_BUNDLE },
        },
        {
            title: 'create: a delivered soft-deleted document',
            action: c.ensure, params: { _hid: hid, ...identity, label: 'Probe', deleted: true },
        },
        {
            title: 'create: unknown bundle and no bundleHid',
            action: c.ensure, params: { name: 'probe', bundle: 'nowhere', label: 'Probe' },
        },
        {
            title: 'create: a same-named file holding another document is overwritten',
            seed: { [ownFile(c)]: neighbour(c.type === 'menu' ? 'view' : 'menu') },
            action: c.ensure, params: { _hid: hid, ...identity, label: 'Probe' },
        },
        {
            title: 'update: hand-written document (comments, own key order, operator key) with changed and cleared keys',
            seed: { [ownFile(c)]: handWritten(c) },
            action: c.ensure, params: { ...identity, ...c.changed },
        },
        {
            title: 'update: every key as on disk ("unchanged") — the file is rewritten all the same',
            seed: { [ownFile(c)]: handWritten(c) },
            action: c.ensure, params: { ...identity, label: 'Probe', ...c.full },
        },
        {
            title: 'update: inside a multi-document file',
            seed: { [SHARED_FILE]: sharedFile(c) },
            action: c.ensure, params: { ...identity, ...c.changed },
        },
        {
            title: 'update: a soft-deleted document',
            seed: { [ownFile(c)]: handWritten(c, { deleted: true }) },
            action: c.ensure, params: { ...identity, ...c.changed },
        },
        {
            title: 'remove: bundle looked up by name',
            seed: { [ownFile(c)]: handWritten(c) },
            action: c.remove, params: { name: 'probe', bundle: FIXTURE_BUNDLE },
        },
        {
            title: c.removeUnlinks
                ? 'remove: inside a multi-document file — the whole file is unlinked, its other documents with it (defect)'
                : 'remove: inside a multi-document file',
            seed: { [SHARED_FILE]: sharedFile(c) },
            action: c.remove, params: identity,
        },
        {
            title: 'remove: missing document',
            action: c.remove, params: identity,
        },
        {
            title: 'create: a long label — the dump folds a line over 80 characters at a space',
            action: c.ensure, params: { _hid: hid, ...identity, label: LONG_TEXT },
        },
        {
            title: 'update: a multi-line label with a line over 80 characters — the dump picks the block style',
            seed: { [ownFile(c)]: handWritten(c) },
            action: c.ensure, params: { ...identity, label: MULTI_LINE_TEXT },
        },
        {
            title: 'create: bundleHid given, no bundle of that name on disk — no lookup, filed under the name',
            action: c.ensure, params: { _hid: hid, name: 'probe', bundle: 'nowhere', bundleHid: FIXTURE_BUNDLE_HID, label: 'Probe' },
        },
        {
            title: c.writesBackByBundle
                ? 'update: a multi-document file where a same-named document of another bundle comes first — writeFile matches bundle + name + type, so the namesake stays as it is'
                : 'update: a multi-document file where a same-named document of another bundle comes first — writeFile matches name + type and overwrites that namesake (defect)',
            seed: { [SHARED_FILE]: sharedFileWithNamesake(c) },
            action: c.ensure, params: { ...identity, ...c.changed },
        },
        {
            title: c.removeUnlinks
                ? 'remove: a multi-document file where a same-named document of another bundle comes first — the whole file is unlinked, the namesake with it (defect)'
                : 'remove: a multi-document file where a same-named document of another bundle comes first — the namesake is replaced, the document itself stays live (defect)',
            seed: { [SHARED_FILE]: sharedFileWithNamesake(c) },
            action: c.remove, params: identity,
        },
        // Every other update sends the label and no hid, so a writer that also touches keys it
        // was not sent (a label falling back to the name, a delivered hid replacing the stored
        // one) would pass all of the above — these two render the whole file for exactly that.
        {
            title: 'update: one key sent, no label — the label and every key not sent stay as they are',
            seed: { [ownFile(c)]: handWritten(c) },
            action: c.ensure, params: { ...identity, ...Object.fromEntries(Object.entries(c.changed).filter(([key]) => key !== 'label').slice(0, 1)) },
        },
        {
            title: 'update: a delivered hid that differs from the stored one — found by name, the stored hid stays',
            seed: { [ownFile(c)]: handWritten(c) },
            action: c.ensure, params: { _hid: fixtureHid(c.prefix, 'otherInstallation'), ...identity, label: 'Probe' },
        },
        ...featureKeyScenarios(c),
    ];
}

function docMatrix(c: DocTypeCase): MatrixSubject {
    const hid = fixtureHid(c.prefix, c.doc);
    return {
        ensure: c.ensure,
        identity: { name: 'probe', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID },
        create: { _hid: hid },
        file: ownFile(c),
        document: (extra) => yaml.dump({ _hid: hid, type: c.type, bundle: FIXTURE_BUNDLE_HID, name: 'probe', label: 'Probe', ...extra }),
        keys: [...new Set(['label', ...Object.keys(c.full), 'deleted'])],
    };
}


// ── bundle ────────────────────────────────────────────────────────────

const PARCELS_HID = SECOND_BUNDLE;
/** What the core of the parcels bundle needs: the core of the fixture bundle and one of its features. */
const PARCELS_REQUIRES = [{ bundle: FIXTURE_BUNDLE_HID, label: 'Safety net' }, { bundle: FIXTURE_BUNDLE_HID, feature: FEATURE }];
const PARCELS_FILE = 'parcels/parcels.bundle.yml';
const PARCELS_HAND_WRITTEN = [
    '# The parcels bundle, kept by hand.',
    'type: bundle',
    `_hid: ${PARCELS_HID}`,
    'name: parcels',
    'color: "#3366ff"',
    'icon: inventory_2 # the box',
    'description: Parcels and carriers',
    'requires:',
    `  - bundle: ${FIXTURE_BUNDLE_HID} # the core of the safety bundle`,
    '    label: Safety net',
    `  - bundle: ${FIXTURE_BUNDLE_HID}`,
    `    feature: ${FEATURE}`,
    'label: Parcels',
    'x-operator-note: a key no schema knows',
    '',
].join('\n');

function bundleScenarios(): Array<Scenario> {
    const full = { label: 'Parcels', description: 'Parcels and carriers', icon: 'inventory_2', color: '#3366ff', requires: PARCELS_REQUIRES };
    return [
        { title: 'create: every key, delivered hid', action: 'ensureBundle', params: { _hid: PARCELS_HID, name: 'parcels', ...full } },
        { title: 'create: minimal — no hid, no label', action: 'ensureBundle', params: { name: 'parcels' } },
        {
            title: 'update: hand-written bundle with changed and cleared keys',
            seed: { [PARCELS_FILE]: PARCELS_HAND_WRITTEN },
            action: 'ensureBundle', params: { name: 'parcels', label: 'Shipments', description: '', color: null },
        },
        {
            title: 'update: every key as on disk ("unchanged") — the file is rewritten all the same',
            seed: { [PARCELS_FILE]: PARCELS_HAND_WRITTEN },
            action: 'ensureBundle', params: { _hid: PARCELS_HID, name: 'parcels', ...full },
        },
        { title: 'remove', seed: { [PARCELS_FILE]: PARCELS_HAND_WRITTEN }, action: 'removeBundle', params: { name: 'parcels' } },
        { title: 'remove: missing bundle', action: 'removeBundle', params: { name: 'parcels' } },
        { title: 'create: a long label — the dump folds a line over 80 characters', action: 'ensureBundle', params: { _hid: PARCELS_HID, name: 'parcels', label: LONG_TEXT } },
        {
            title: 'update: a multi-line description — the dump picks the block style',
            seed: { [PARCELS_FILE]: PARCELS_HAND_WRITTEN },
            action: 'ensureBundle', params: { name: 'parcels', description: MULTI_LINE_TEXT },
        },
        {
            title: 'update: a delivered hid that differs from the stored one — found by name, the stored hid stays',
            seed: { [PARCELS_FILE]: PARCELS_HAND_WRITTEN },
            action: 'ensureBundle', params: { _hid: fixtureHid('Bundle', 'otherInstallation'), name: 'parcels', label: 'Parcels' },
        },
    ];
}

function bundleMatrix(): MatrixSubject {
    return {
        ensure: 'ensureBundle',
        identity: { name: 'parcels' },
        create: { _hid: PARCELS_HID },
        file: PARCELS_FILE,
        document: (extra) => yaml.dump({ _hid: PARCELS_HID, type: 'bundle', name: 'parcels', label: 'Probe', ...extra }),
        keys: ['label', 'description', 'icon', 'color', 'requires'],
    };
}


// ── entity ────────────────────────────────────────────────────────────

const SECOND_ENTITY = fixtureHid('Entity', 'secondEntity');
const NOTE_FIELD = fixtureHid('Field__string', 'noteField');
const WIDTH_FIELD = fixtureHid('Field__number', 'widthField');
const FOREIGN_FIELD = fixtureHid('Field__string', 'foreignField');
const PARCEL_FILE = `${FIXTURE_BUNDLE}/entities/parcel.entity.yml`;
const ENTITY_KEYS_FULL: Values = {
    description: 'A parcel on its way', disableTenantScope: false, disableVersionSnapshot: true, disableVersion: false,
    versionSquashWindowMinutes: 10, defaultMenu: MENU, defaultDisplay: DISPLAY, defaultReferenceLabel: '{{values.name}}',
    search: { fields: ['name'] },
};

function parcelHandWritten(fields: Record<string, string> = { width: WIDTH_FIELD }, extra: Values = {}): string {
    const reversed = Object.fromEntries(Object.entries(ENTITY_KEYS_FULL).reverse());
    return [
        '# The parcel entity, kept by hand.',
        'type: entity',
        `_hid: ${ENTITY}`,
        `bundle: ${FIXTURE_BUNDLE_HID}`,
        'name: parcel',
        'label: Parcel # an inline comment',
        yaml.dump({ ...reversed, ...extra, fields }).trimEnd(),
        'x-operator-note: a key no schema knows',
        '',
    ].join('\n');
}

function widthFieldFile(): string {
    return yaml.dump({ _hid: WIDTH_FIELD, type: 'field', fieldType: 'number', bundle: FIXTURE_BUNDLE_HID, name: 'width', label: 'Width', defaultValue: 0 });
}

function entityScenarios(): Array<Scenario> {
    const identity: IMigrationOperationParams = { name: 'parcel', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID };
    const seeded = { [PARCEL_FILE]: parcelHandWritten() };
    /** The parcel as an entity of the fixture feature, below the folder of the feature. */
    const ofFeature = { ...FEATURE_SEED, [`${FEATURE_ROOT}/entities/parcel.entity.yml`]: parcelHandWritten({ width: WIDTH_FIELD }, { feature: FEATURE }) };
    return [
        {
            title: 'ensureEntity create: every key — a fields param is ignored, the map starts empty',
            action: 'ensureEntity', params: { _hid: ENTITY, ...identity, label: 'Parcel', ...ENTITY_KEYS_FULL, fields: { width: WIDTH_FIELD } },
        },
        {
            title: 'ensureEntity create: the bundle does not exist yet and is created on the fly',
            action: 'ensureEntity', params: { name: 'parcel', bundle: 'fresh' },
        },
        {
            title: 'ensureEntity update: hand-written entity with changed and cleared keys (fields map untouched)',
            seed: seeded,
            action: 'ensureEntity', params: { ...identity, label: 'Parcels', description: '', disableVersion: true, search: null, defaultMenu: PARENT_MENU },
        },
        {
            title: 'ensureEntity update: a cleared label is kept',
            seed: seeded,
            action: 'ensureEntity', params: { ...identity, label: '' },
        },
        {
            title: 'ensureEntity update: every key as on disk ("unchanged") — the file is rewritten all the same',
            seed: seeded,
            action: 'ensureEntity', params: { ...identity, label: 'Parcel', ...ENTITY_KEYS_FULL },
        },
        { title: 'createEntity: already there', seed: seeded, action: 'createEntity', params: { ...identity, label: 'Parcel' } },
        {
            title: 'createEntity: new entity',
            action: 'createEntity', params: { _hid: SECOND_ENTITY, name: 'carrier', bundle: FIXTURE_BUNDLE, label: 'Carrier', description: 'Who ships', defaultMenu: MENU },
        },
        { title: 'removeEntity', seed: seeded, action: 'removeEntity', params: identity },
        { title: 'removeEntity: already absent', action: 'removeEntity', params: identity },
        {
            title: 'renameEntity',
            seed: seeded,
            action: 'renameEntity', params: { bundle: FIXTURE_BUNDLE, from: 'parcel', to: 'consignment', label: 'Consignment' },
        },
        {
            title: 'renameEntity: already renamed',
            seed: { [PARCEL_FILE]: parcelHandWritten().replace('name: parcel', 'name: consignment') },
            action: 'renameEntity', params: { bundle: FIXTURE_BUNDLE, from: 'parcel', to: 'consignment' },
        },
        { title: 'renameEntity: neither name exists', action: 'renameEntity', params: { bundle: FIXTURE_BUNDLE, from: 'parcel', to: 'consignment' } },
        {
            title: 'ensureEntity create: a long label — the dump folds a line over 80 characters',
            action: 'ensureEntity', params: { _hid: ENTITY, ...identity, label: LONG_TEXT },
        },
        {
            title: 'ensureEntity update: a multi-line description — the dump picks the block style',
            seed: seeded,
            action: 'ensureEntity', params: { ...identity, description: MULTI_LINE_TEXT },
        },
        {
            title: 'ensureEntity update: a delivered hid that differs from the stored one — found by name, the stored hid stays',
            seed: seeded,
            action: 'ensureEntity', params: { _hid: fixtureHid('Entity', 'otherInstallation'), ...identity, label: 'Parcel' },
        },
        // The key `feature`, each on a tree that holds the yml of the fixture feature.
        {
            title: 'ensureEntity create: an entity of a feature — filed below the folder of the feature, the key right after the bundle',
            seed: FEATURE_SEED,
            action: 'ensureEntity', params: { _hid: ENTITY, ...identity, feature: FEATURE, label: 'Parcel' },
        },
        {
            title: 'ensureEntity update: a feature sent to an entity of the core — the key is set in place, after the stored keys, and the file stays where it lies',
            seed: { ...FEATURE_SEED, ...seeded },
            action: 'ensureEntity', params: { ...identity, feature: FEATURE },
        },
        {
            title: 'ensureEntity update as owner without a feature — the entity goes back to the core: the key is deleted, the file stays where it lies',
            seed: ofFeature,
            action: 'ensureEntity', params: { ...identity, delivery: 'owner' },
        },
        {
            title: 'ensureEntity update without a delivery and without a feature — the key is kept',
            seed: ofFeature,
            action: 'ensureEntity', params: { ...identity, label: 'Parcel of the feature' },
        },
    ];
}

function entityMatrix(): MatrixSubject {
    return {
        ensure: 'ensureEntity',
        identity: { name: 'parcel', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID },
        create: { _hid: ENTITY },
        file: PARCEL_FILE,
        document: (extra) => yaml.dump({ _hid: ENTITY, type: 'entity', bundle: FIXTURE_BUNDLE_HID, name: 'parcel', label: 'Probe', fields: {}, ...extra }),
        keys: ['label', ...Object.keys(ENTITY_KEYS_FULL), 'fields'],
    };
}


// ── field ─────────────────────────────────────────────────────────────

const NOTE_FILE = `${FIXTURE_BUNDLE}/fields/note.field.yml`;

/** The note field as an operator keeps it. With `feature` it is a field of that feature. */
function noteHandWritten(feature?: string): string {
    return [
        '# The note field, kept by hand.',
        'type: field',
        `_hid: ${NOTE_FIELD}`,
        'fieldType: string',
        `bundle: ${FIXTURE_BUNDLE_HID}`,
        ...(feature ? [`feature: ${feature}`] : []),
        'name: note',
        'label: Note # an inline comment',
        'options:',
        '  maxLength: 80',
        'x-operator-note: a key no schema knows',
        '',
    ].join('\n');
}

const NOTE_HAND_WRITTEN = noteHandWritten();

function fieldScenarios(): Array<Scenario> {
    const withParcel = (fields: Record<string, string>): TreeFiles => ({
        [PARCEL_FILE]: parcelHandWritten(fields),
        [`${FIXTURE_BUNDLE}/fields/width.field.yml`]: widthFieldFile(),
    });
    const onParcel = { entity: 'parcel', bundle: FIXTURE_BUNDLE };
    const note: IMigrationOperationParams = { _hid: NOTE_FIELD, name: 'note', bundle: FIXTURE_BUNDLE, fieldType: 'string', label: 'Note' };
    /** The note as a field of the fixture feature, below the folder of the feature. */
    const ofFeature = { ...FEATURE_SEED, [`${FEATURE_ROOT}/fields/note.field.yml`]: noteHandWritten(FEATURE) };
    return [
        {
            title: 'ensureField standalone create: passthrough keys, optional, default → defaultValue',
            action: 'ensureField',
            params: { _hid: NOTE_FIELD, name: 'note', bundle: FIXTURE_BUNDLE, fieldType: 'string', label: 'Note', optional: true, default: 'n/a', options: { maxLength: 80 }, description: 'Free text' },
        },
        {
            title: 'ensureField standalone create from a migration file: the executor\'s _sourcePath stays out of the yml',
            // Older cores wrote this path into the yml, folded by js-yaml (`>-`). The golden shows it is gone.
            sourcePath: `${FIXTURE_BUNDLE}/migrations/0001__create-the-note-field-of-the-safety-net-bundle.migration.yml`,
            action: 'ensureField',
            params: { _hid: NOTE_FIELD, name: 'note', bundle: FIXTURE_BUNDLE, fieldType: 'string', label: 'Note' },
        },
        {
            title: 'ensureField standalone update by hid: no label sent → the label falls back to the name',
            seed: { [NOTE_FILE]: NOTE_HAND_WRITTEN },
            action: 'ensureField',
            params: { _hid: NOTE_FIELD, name: 'note', bundle: FIXTURE_BUNDLE, fieldType: 'string', optional: false, description: 'Changed' },
        },
        {
            title: 'ensureField standalone: hid unknown, the name is taken by another field',
            seed: { [NOTE_FILE]: NOTE_HAND_WRITTEN.replace(NOTE_FIELD, FOREIGN_FIELD) },
            action: 'ensureField',
            params: { _hid: NOTE_FIELD, name: 'note', bundle: FIXTURE_BUNDLE, fieldType: 'string', label: 'Note' },
        },
        {
            title: 'ensureField on an entity: creates the field file and docks it',
            seed: withParcel({ width: WIDTH_FIELD }),
            action: 'ensureField', params: { _hid: NOTE_FIELD, ...onParcel, name: 'note', fieldType: 'string', label: 'Note' },
        },
        {
            title: 'ensureField on an entity: already docked under its name — skipped',
            seed: withParcel({ width: WIDTH_FIELD, note: NOTE_FIELD }),
            action: 'ensureField', params: { _hid: NOTE_FIELD, ...onParcel, name: 'note', fieldType: 'string', label: 'Note' },
        },
        {
            title: 'ensureField on an entity: docked under another key — skipped',
            seed: withParcel({ width: WIDTH_FIELD, remark: NOTE_FIELD }),
            action: 'ensureField', params: { _hid: NOTE_FIELD, ...onParcel, name: 'note', fieldType: 'string', label: 'Note' },
        },
        {
            title: 'ensureFieldInEntity: docks an existing field by hid',
            seed: { ...withParcel({ width: WIDTH_FIELD }), [NOTE_FILE]: NOTE_HAND_WRITTEN },
            action: 'ensureFieldInEntity', params: { ...onParcel, bundleHid: FIXTURE_BUNDLE_HID, key: 'note', field: NOTE_FIELD },
        },
        {
            title: 'ensureFieldInEntity: the field does not exist',
            seed: withParcel({ width: WIDTH_FIELD }),
            action: 'ensureFieldInEntity', params: { ...onParcel, bundleHid: FIXTURE_BUNDLE_HID, key: 'note', field: NOTE_FIELD },
        },
        {
            title: 'addField',
            seed: withParcel({ width: WIDTH_FIELD }),
            action: 'addField', params: { _hid: NOTE_FIELD, ...onParcel, name: 'note', fieldType: 'string', label: 'Note', optional: true },
        },
        { title: 'removeField: un-docks and deletes the field file', seed: withParcel({ width: WIDTH_FIELD }), action: 'removeField', params: { ...onParcel, name: 'width' } },
        { title: 'renameField', seed: withParcel({ width: WIDTH_FIELD }), action: 'renameField', params: { ...onParcel, from: 'width', to: 'breadth', label: 'Breadth' } },
        {
            title: 'changeFieldType: a new hid is minted and re-docked',
            seed: withParcel({ width: WIDTH_FIELD }),
            action: 'changeFieldType', params: { ...onParcel, name: 'width', from: 'number', to: 'string' },
        },
        { title: 'setDefault', seed: withParcel({ width: WIDTH_FIELD }), action: 'setDefault', params: { ...onParcel, name: 'width', default: 5 } },
        { title: 'setDefault: the entity is not there yet', action: 'setDefault', params: { ...onParcel, name: 'width', default: 5 } },
        // The _sourcePath leak had three write paths (helpers.ts: standalone create, standalone
        // update, addFieldToEntity) — each stays locked, so no generic writer can bring it back.
        {
            title: 'ensureField standalone update from a migration file: _sourcePath stays out of the yml',
            sourcePath: `${FIXTURE_BUNDLE}/migrations/0002__update-the-note-field-of-the-safety-net-bundle.migration.yml`,
            seed: { [NOTE_FILE]: NOTE_HAND_WRITTEN },
            action: 'ensureField',
            params: { _hid: NOTE_FIELD, name: 'note', bundle: FIXTURE_BUNDLE, fieldType: 'string', label: 'Note' },
        },
        {
            title: 'addField from a migration file: _sourcePath stays out of the new field yml',
            sourcePath: `${FIXTURE_BUNDLE}/migrations/0003__add-the-note-field-to-the-parcel-of-the-safety-bundle.migration.yml`,
            seed: withParcel({ width: WIDTH_FIELD }),
            action: 'addField', params: { _hid: NOTE_FIELD, ...onParcel, name: 'note', fieldType: 'string', label: 'Note' },
        },
        // A field yml an older core wrote from a migration file keeps the leaked key until it is
        // written again: an update drops it, so a designer save or an app delivery still cleans it.
        {
            title: 'ensureField standalone update of a yml that still carries an older core\'s _sourcePath: the update drops it',
            seed: { [NOTE_FILE]: `${NOTE_HAND_WRITTEN}_sourcePath: /elsewhere/migrations/0061__update-field-productcode.migration.yml\n` },
            action: 'ensureField',
            params: { _hid: NOTE_FIELD, name: 'note', bundle: FIXTURE_BUNDLE, fieldType: 'string', label: 'Note' },
        },
        {
            title: 'ensureField standalone create: a long description — the dump folds a line over 80 characters',
            action: 'ensureField',
            params: { _hid: NOTE_FIELD, name: 'note', bundle: FIXTURE_BUNDLE, fieldType: 'string', label: 'Note', description: LONG_TEXT },
        },
        {
            title: 'ensureField standalone update: a multi-line description — the dump picks the block style',
            seed: { [NOTE_FILE]: NOTE_HAND_WRITTEN },
            action: 'ensureField',
            params: { _hid: NOTE_FIELD, name: 'note', bundle: FIXTURE_BUNDLE, fieldType: 'string', label: 'Note', description: MULTI_LINE_TEXT },
        },
        // The key `feature`, each on a tree that holds the yml of the fixture feature.
        {
            title: 'ensureField standalone create: a field of a feature — filed below the folder of the feature, the key right after the bundle',
            seed: FEATURE_SEED,
            action: 'ensureField', params: { ...note, feature: FEATURE },
        },
        {
            title: 'ensureField standalone update: a feature sent to a field of the core — the key is set in place, after the stored keys, and the file stays where it lies',
            seed: { ...FEATURE_SEED, [NOTE_FILE]: NOTE_HAND_WRITTEN },
            action: 'ensureField', params: { ...note, feature: FEATURE },
        },
        {
            title: 'ensureField standalone update as owner without a feature — the field goes back to the core: the key is deleted, the file stays where it lies',
            seed: ofFeature,
            action: 'ensureField', params: { ...note, delivery: 'owner' },
        },
        {
            title: 'ensureField standalone update without a delivery and without a feature — the key is kept',
            seed: ofFeature,
            action: 'ensureField', params: { ...note, description: 'Changed' },
        },
    ];
}

function fieldMatrix(): MatrixSubject {
    return {
        ensure: 'ensureField',
        identity: { _hid: NOTE_FIELD, name: 'note', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID, fieldType: 'string' },
        create: {},
        file: NOTE_FILE,
        document: (extra) => yaml.dump({ _hid: NOTE_FIELD, type: 'field', fieldType: 'string', bundle: FIXTURE_BUNDLE_HID, name: 'note', label: 'Probe', ...extra }),
        keys: ['label', 'optional', 'default', 'description', 'options'],
        storedKey: (key) => (key === 'default' ? 'defaultValue' : key),
    };
}


// ── translation ───────────────────────────────────────────────────────

const TRANSLATION_DE = fixtureHid('Translation', 'translationDe');
const TRANSLATION_EN = fixtureHid('Translation', 'translationEn');
const DE_FILE = `${FIXTURE_BUNDLE}/translation.${FIXTURE_BUNDLE}.de.yml`;
const EN_FILE = `${FIXTURE_BUNDLE}/translation.${FIXTURE_BUNDLE}.en.yml`;

function translationFile(hid: string, language: string, strings: Record<string, string>): string {
    return [
        `# ${language} strings of the safety bundle, kept by hand.`,
        `_hid: ${hid}`,
        'type: translation',
        `bundle: ${FIXTURE_BUNDLE_HID}`,
        `language: ${language}`,
        yaml.dump({ strings }).trimEnd(),
        '',
    ].join('\n');
}

function translationScenarios(): Array<Scenario> {
    const identity = { bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID };
    const shipped = { Parcel: 'Paket', Carrier: 'Spediteur' };
    const seeded = { [DE_FILE]: translationFile(TRANSLATION_DE, 'de', { Parcel: 'Packerl', Own: 'Eigenes' }) };
    return [
        { title: 'create', action: 'ensureTranslation', params: { _hid: TRANSLATION_DE, ...identity, language: 'de', strings: shipped } },
        {
            title: 'update: shipped strings win, the operator\'s own strings stay',
            seed: seeded,
            action: 'ensureTranslation', params: { ...identity, language: 'de', strings: shipped },
        },
        {
            title: 'update: the shipped strings are already there ("unchanged")',
            seed: { [DE_FILE]: translationFile(TRANSLATION_DE, 'de', { ...shipped, Own: 'Eigenes' }) },
            action: 'ensureTranslation', params: { ...identity, language: 'de', strings: shipped },
        },
        {
            title: 'update: found by language among several translation files',
            seed: { ...seeded, [EN_FILE]: translationFile(TRANSLATION_EN, 'en', { Parcel: 'Parcel' }) },
            action: 'ensureTranslation', params: { ...identity, language: 'en', strings: { Carrier: 'Carrier' } },
        },
        {
            title: 'remove: strips the shipped keys, the operator\'s own strings stay',
            seed: seeded,
            action: 'removeTranslation', params: { ...identity, language: 'de', strings: { Parcel: 'Paket' } },
        },
        {
            title: 'remove: the last string goes — the file is soft-deleted',
            seed: { [DE_FILE]: translationFile(TRANSLATION_DE, 'de', { Parcel: 'Packerl' }) },
            action: 'removeTranslation', params: { ...identity, language: 'de', strings: { Parcel: 'Paket' } },
        },
        { title: 'remove: missing translation', action: 'removeTranslation', params: { ...identity, language: 'de', strings: shipped } },
        {
            title: 'create: a long string — the dump folds a line over 80 characters',
            action: 'ensureTranslation', params: { _hid: TRANSLATION_DE, ...identity, language: 'de', strings: { Parcel: LONG_TEXT } },
        },
        {
            title: 'update: a multi-line string — the dump picks the block style',
            seed: seeded,
            action: 'ensureTranslation', params: { ...identity, language: 'de', strings: { Carrier: MULTI_LINE_TEXT } },
        },
        {
            title: 'update: a delivered hid that differs from the stored one — found by language, the stored hid stays',
            seed: seeded,
            action: 'ensureTranslation', params: { _hid: fixtureHid('Translation', 'otherInstallation'), ...identity, language: 'de', strings: shipped },
        },
    ];
}


/** What `bundle.golden.txt` holds: every bundle scenario, then its matrix, through the production dispatch. */
async function renderBundleGolden(): Promise<string> {
    const sections = [
        header('bundle migration writers (ensureBundle, removeBundle, changeKind)'),
        ...await renderScenarios(bundleScenarios()),
        await renderMatrix(bundleMatrix()),
    ];
    return sections.join('\n\n');
}


/** What `entity.golden.txt` holds: every entity scenario, then its matrix, through the production dispatch. */
async function renderEntityGolden(): Promise<string> {
    const sections = [
        header('entity migration writers (ensureEntity, createEntity, removeEntity, renameEntity, changeKind)'),
        ...await renderScenarios(entityScenarios()),
        await renderMatrix(entityMatrix()),
    ];
    return sections.join('\n\n');
}


/** What `field.golden.txt` holds: every field scenario, then its matrix, through the production dispatch. */
async function renderFieldGolden(): Promise<string> {
    const sections = [
        header('field migration writers (ensureField, ensureFieldInEntity, addField, removeField, renameField, changeFieldType, setDefault, changeKind)'),
        ...await renderScenarios(fieldScenarios()),
        await renderMatrix(fieldMatrix()),
    ];
    return sections.join('\n\n');
}


/** What `translation.golden.txt` holds: every translation scenario through the production dispatch. */
async function renderTranslationGolden(): Promise<string> {
    const sections = [
        header('translation migration writers (ensureTranslation, removeTranslation, changeKind)'),
        ...await renderScenarios(translationScenarios()),
    ];
    return sections.join('\n\n');
}


/** The golden of a document type: its scenarios, then its empty-value matrix. */
async function renderDocGolden(c: DocTypeCase): Promise<string> {
    return [
        header(`${c.type} migration writers (${c.ensure}, ${c.remove}, changeKind)`),
        ...await renderScenarios(docScenarios(c)),
        await renderMatrix(docMatrix(c)),
    ].join('\n\n');
}

/** Every scenario of every writer above, for the sweeps that hold for all of them. */
function everyScenario(): Array<Scenario> {
    return [
        ...DOC_TYPES.flatMap((c) => docScenarios(c)),
        ...bundleScenarios(), ...entityScenarios(), ...fieldScenarios(), ...translationScenarios(),
    ];
}

/** The migration file the `_sourcePath` sweep runs every scenario from that names none of its own. */
const SWEEP_MIGRATION_FILE = `${FIXTURE_BUNDLE}/migrations/0004__the-sweep-of-every-writer.migration.yml`;

/** Every scenario, run from a migration file, that leaves a `_sourcePath` key in a yml. */
async function sourcePathLeaks(scenarios: Array<Scenario>): Promise<Array<string>> {
    const leaks: Array<string> = [];
    for (const scenario of scenarios) {
        const tree = await ConfigTree.create(scenario.seed);
        try {
            await tree.apply(scenario.action, scenario.params, scenario.sourcePath ?? SWEEP_MIGRATION_FILE);
            for (const [path, content] of await tree.snapshot()) {
                if (/^\s*_sourcePath:/m.test(content)) {
                    leaks.push(`${scenario.action} — ${scenario.title}: ${path}`);
                }
            }
        } finally {
            await tree.dispose();
        }
    }
    return leaks;
}


// ── the specs ─────────────────────────────────────────────────────────

describe('config migration writers — golden characterization', () => {

    let restoreLog: () => void = () => undefined;

    beforeAll(() => {
        // Every writer logs each write; hundreds of scenarios would bury a failure.
        const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        restoreLog = () => spy.mockRestore();
    });

    afterAll(() => {
        restoreLog();
    });


    for (const c of DOC_TYPES) {
        it(`${c.type}: ${c.ensure} / ${c.remove} / changeKind`, async () => {
            expectGolden(import.meta.url, `${c.type}.golden.txt`, await renderDocGolden(c));
        });
    }


    it('bundle: ensureBundle / removeBundle / changeKind', async () => {
        expectGolden(import.meta.url, 'bundle.golden.txt', await renderBundleGolden());
    });


    // The built-in descriptor hooks the bundle writers: the dispatch reaches them through
    // ConfigMigrationAdapter.run, which has no method named like the actions.
    it('bundle: through the descriptor\'s hooks, the same golden', async () => {
        const methods: MigrationActionMethods = ConfigMigrationAdapter.prototype;
        const run = jest.spyOn(ConfigMigrationAdapter.prototype, 'run');
        try {
            expectSameAsGolden(import.meta.url, 'bundle.golden.txt', await renderBundleGolden());
            expect([...new Set(run.mock.calls.map(([action]) => action))].sort()).toEqual(['ensureBundle', 'removeBundle']);
            expect([methods.ensureBundle, methods.removeBundle]).toEqual([undefined, undefined]);
        } finally {
            run.mockRestore();
        }
    });


    it('entity: ensureEntity / createEntity / removeEntity / renameEntity / changeKind', async () => {
        expectGolden(import.meta.url, 'entity.golden.txt', await renderEntityGolden());
    });


    // The built-in descriptor hooks the entity writers: the dispatch reaches them through
    // ConfigMigrationAdapter.run, which has no method named like the actions. createEntity and
    // renameEntity stay by name.
    it('entity: through the descriptor\'s hooks, the same golden', async () => {
        const methods: MigrationActionMethods = ConfigMigrationAdapter.prototype;
        const run = jest.spyOn(ConfigMigrationAdapter.prototype, 'run');
        const createByName = jest.spyOn(ConfigMigrationAdapter.prototype, 'createEntity');
        const renameByName = jest.spyOn(ConfigMigrationAdapter.prototype, 'renameEntity');
        try {
            expectSameAsGolden(import.meta.url, 'entity.golden.txt', await renderEntityGolden());
            expect([...new Set(run.mock.calls.map(([action]) => action))].sort()).toEqual(['ensureEntity', 'removeEntity']);
            expect([methods.ensureEntity, methods.removeEntity]).toEqual([undefined, undefined]);
            expect(createByName).toHaveBeenCalled();
            expect(renameByName).toHaveBeenCalled();
        } finally {
            run.mockRestore();
            createByName.mockRestore();
            renameByName.mockRestore();
        }
    });


    it('field: ensureField / ensureFieldInEntity / addField / removeField / renameField / changeFieldType / setDefault', async () => {
        expectGolden(import.meta.url, 'field.golden.txt', await renderFieldGolden());
    });


    // The built-in descriptor hooks the field writers: the dispatch reaches them through
    // ConfigMigrationAdapter.run, which has no method named like the actions. The instructions stay by
    // name.
    it('field: through the descriptor\'s hooks, the same golden', async () => {
        const methods: MigrationActionMethods = ConfigMigrationAdapter.prototype;
        const run = jest.spyOn(ConfigMigrationAdapter.prototype, 'run');
        const instructions = [
            jest.spyOn(ConfigMigrationAdapter.prototype, 'ensureFieldInEntity'), jest.spyOn(ConfigMigrationAdapter.prototype, 'addField'),
            jest.spyOn(ConfigMigrationAdapter.prototype, 'renameField'), jest.spyOn(ConfigMigrationAdapter.prototype, 'changeFieldType'),
            jest.spyOn(ConfigMigrationAdapter.prototype, 'setDefault'),
        ];
        try {
            expectSameAsGolden(import.meta.url, 'field.golden.txt', await renderFieldGolden());
            expect([...new Set(run.mock.calls.map(([action]) => action))].sort()).toEqual(['ensureField', 'removeField']);
            expect([methods.ensureField, methods.removeField]).toEqual([undefined, undefined]);
            for (const instruction of instructions) {
                expect(instruction).toHaveBeenCalled();
            }
        } finally {
            run.mockRestore();
            for (const instruction of instructions) {
                instruction.mockRestore();
            }
        }
    });


    it('translation: ensureTranslation / removeTranslation / changeKind', async () => {
        expectGolden(import.meta.url, 'translation.golden.txt', await renderTranslationGolden());
    });


    // The built-in descriptor hooks the translation writers: the dispatch reaches them through
    // ConfigMigrationAdapter.run, which has no method named like the actions.
    it('translation: through the descriptor\'s hooks, the same golden', async () => {
        const methods: MigrationActionMethods = ConfigMigrationAdapter.prototype;
        const run = jest.spyOn(ConfigMigrationAdapter.prototype, 'run');
        try {
            expectSameAsGolden(import.meta.url, 'translation.golden.txt', await renderTranslationGolden());
            expect([...new Set(run.mock.calls.map(([action]) => action))].sort()).toEqual(['ensureTranslation', 'removeTranslation']);
            expect([methods.ensureTranslation, methods.removeTranslation]).toEqual([undefined, undefined]);
        } finally {
            run.mockRestore();
        }
    });


    // The executor hands every operation the migration file it comes from as `_sourcePath`
    // (a databaseScript resolves its module by it). It says where an operation came from and is
    // no part of a configuration — no writer may copy it into a yml, however it treats its params.
    it('no writer copies the executor\'s _sourcePath into a yml, whatever the operation', async () => {
        expect(await sourcePathLeaks(everyScenario())).toEqual([]);
    });
});
