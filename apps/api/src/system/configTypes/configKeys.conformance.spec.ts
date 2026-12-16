import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import { fileURLToPath } from 'node:url';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import { CONFIG_TYPES } from 'herp-types';
import type { ConfigTypeName, IMigrationOperationParams, MigrationAction } from 'herp-types';
import TestSetup from '../../../test/TestSetup.js';
import { ConfigTree, FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID, fixtureHid, type FixtureHexName } from '../../../test/configTree/configTree.js';
import type { IAssetType } from '../assetTypes/AssetType.js';
import AssetTypeService from '../assetTypes/AssetTypeService.js';
import type { IBundle } from '../bundles/Bundle.js';
import BundleService from '../bundles/BundleService.js';
import type { IDashboard } from '../dashboards/Dashboard.js';
import DashboardService from '../dashboards/DashboardService.js';
import type { IDisplay } from '../displays/Display.js';
import DisplayService from '../displays/DisplayService.js';
import type { IEntity } from '../entities/Entity.js';
import EntityService from '../entities/EntityService.js';
import type { IValues } from '../fields/BaseCollection.js';
import type Field from '../fields/Field.js';
import FieldString from '../fields/fields/FieldString.js';
import FieldService from '../fields/FieldService.js';
import type { IFieldWidget } from '../fieldWidgets/FieldWidget.js';
import FieldWidgetService from '../fieldWidgets/FieldWidgetService.js';
import type { IForm } from '../forms/Form.js';
import FormService from '../forms/FormService.js';
import type { ILayout } from '../layout/Layout.js';
import LayoutService from '../layout/LayoutService.js';
import type { IMenu } from '../menu/Menu.js';
import MenuService from '../menu/MenuService.js';
import { ENTITY_KEYS } from '../entities/entityMigrationOperations.js';
import { FIELD_EXCLUDE_KEYS } from '../fields/fieldFiles.js';
import MigrationService from '../migrations/MigrationService.js';
import type { IPersona } from '../personas/Persona.js';
import PersonaService from '../personas/PersonaService.js';
import type SchemaBase from '../schemas/SchemaBase.js';
import SchemaService from '../schemas/SchemaService.js';
import type { ITimeline } from '../timelines/Timeline.js';
import TimelineConfigService from '../timelines/TimelineConfigService.js';
import type { IView } from '../views/View.js';
import ViewService from '../views/ViewService.js';
import type { IWorkflow } from '../workflows/Workflow.js';
import WorkflowConfigService from '../workflows/WorkflowConfigService.js';
import ConfigTypeRegistry from './ConfigTypeRegistry.js';
import { configParams } from './configParams.js';
import { configTypeInfo, type IConfigTypeDescriptor, type IMigrationPersistence } from './defineConfigType.js';
import type { Emptiness, IConfigKeyRule } from './keyRules.js';

/**
 * @file The key conformance of the config types, driven by the registry: what a type persists is said
 * in one place, the key rules of its descriptor, and this spec holds everything else to them. Every
 * CONFIG_TYPES row has a descriptor, a migration row one of kind `migration`. For every migration
 * descriptor ConfigTypeRegistry.list() holds:
 * - statically, the fields of its schema are its descriptor's keys. Only the soft-delete marker may
 *   have a rule keeping it from a create or a designer save, as it must from the save, and no key is
 *   kept from the change detection, unless KEY_PROBES names it. The rule shapes that carry a quirk
 *   (keepEmpty, createDefault, a non-default onCreate) are pinned per type in RULE_QUIRKS, since the
 *   generic writer and these checks read the same rules, so a changed rule would justify itself;
 * - through the migration executor, by probing rather than by reading lists, which keys its writer
 *   persists on an update and on a create and its change detection detects: whether a key lands for a
 *   value the writer takes, against what the rules say about it. A writer answering a probe with an
 *   error fails. A probe sends one key at a time and starts only from a document without it, so a writer
 *   that never overwrites a value and a detection that only sees an absent key pass here. Those, what an
 *   empty value does, the key order and the standalone field's `default` are not compared here;
 *   RULE_QUIRKS holds the rules and the goldens the bytes of the saves they replay. How a detection
 *   treats a save of several keys, one of them empty or falsy, is held by neither this spec nor the
 *   goldens: one letting that value hide the change of another key of the same save passes both;
 * - the hooks are probed the same way, for the keys of the schema, the rules and EXTRA_CANDIDATES; the
 *   field row, a family without a schema or rules of its own, for the keys the string field's schema
 *   knows: each lands unless its row names it in notPassedThrough. A field named with an entity is
 *   created by a path of its own, probed once more for the same keys, its `default` and the link in the
 *   entity's `fields` map. A key only a hook knows is found where the hook exports its list: ENTITY_KEYS
 *   against the rules, and FIELD_EXCLUDE_KEYS, what a field does not pass through, against its pin. Any
 *   other key a hook writes inline stays out of reach of this spec: whatever only bundle or translation
 *   knows, and a key ensureEntity writes outside ENTITY_KEYS;
 * - each designer save runs through its real service, and what reaches createAndApplyMigration is held
 *   to the document its row saves: in every operation of the type's action, every key of the document
 *   but `type` arrives with its value, which may hold more than the document (what the schema's build
 *   adds) but no less, and `bundle` arrives as the bundle's name, next to its hid in `bundleHid`. A key
 *   its rule keeps from a designer save (`param: false`) never arrives, also where the document holds
 *   it: the bundle's document holds a `requires` list for that. An
 *   update saves another label, and another description where its document holds one, than its create
 *   left, so a builder reading either from before the save fails; every other value is its create's,
 *   so a builder reading another key from before the save passes here. Every key its rules let a
 *   designer send arrives as well, but one its schema has no field of (descriptorOnly) only where the
 *   document holds it, for without a field of the schema a save has no value of it to send. Nothing
 *   else arrives unless the row is a passthrough, and there nothing beyond the document and its type
 *   that its writer does not pass through (NOT_PASSED_THROUGH): such a key steers the writer, as
 *   `entity` takes a field to its entity's map. The field row updates its field once more after
 *   docking it, so an update of a field on an entity is held too. What arrives is what `toParams`
 *   returned exactly where the row or the save says so. What a builder does with 0, false or '' is not
 *   compared, for no document holds one. A clear is held only where a row has a save of it: the
 *   description cleared to null on every row whose document holds one but the field's, whose writer
 *   passes it through, and a timeline's count and an entity's reference besides, each builder handing
 *   on what the document held before; what a builder does with any other cleared key stays out of
 *   reach of this spec, and so does a `fields` map handed to the create of an entity, which sends no
 *   field operation: the map never reaches the yml, and the create's document holds an empty one. A
 *   `toParams` row sends the reference-typed fields of its schema as strings, probed with a value
 *   whose String() differs from itself. The services' source is read only for how many places name
 *   the action in a literal, outside comments, in every file but those naming the actions without
 *   building a save (NOT_DESIGNER_SOURCES): the count has to equal the saves of the row but those
 *   naming in samePlaceAs why they run a place another save of the row runs, so a new place needs a
 *   save as well. Which place a save runs is not checked: one naming no samePlaceAs is taken at its
 *   word that it runs a place of its own. A computed action name stays out of the count.
 * Every difference is an exception named with its reason, and a reason cannot be empty; an exception
 * without a difference fails as well, so the lists only shrink. A newly registered migration type fails
 * until KEY_PROBES holds its row. The failure names the descriptor file and that table, which is all
 * whoever adds a schema field has to know. The checks of the checks run on a synthetic row wherever no
 * writer is needed and name no key of a real row otherwise, so a real row's contents do not fail them.
 * The types without a migration writer (the `dao` and `none` descriptors, and the `untranslated` runtime
 * catalog) are pinned too.
 * The key `feature` is held elsewhere. Every writer handles it alike, like `bundle`, so it counts as
 * an identity key here: featureKey.schema.spec.ts holds its schema field and
 * featureKey.writers.spec.ts its writers.
 */

type Values = Record<string, unknown>;
/** key → why it is an exception. */
type Exceptions = Record<string, string>;

/**
 * Keys every document carries and every writer sets from the operation itself: its probes and the static
 * check do not ask for them, nor for what the descriptor states as its identity. A designer save is held
 * to them like to any other key of its document. `feature` is such a key for every type that carries
 * it: no key rule may name it, and what an update does with it is one function for every writer
 * (keyRules.featureKeyUpdateOf). That function takes a Feature hid only, so a probe's sentinel says
 * nothing about it. featureKey.schema.spec.ts holds its schema field and featureKey.writers.spec.ts
 * its writers.
 */
const IDENTITY_KEYS = new Set(['_hid', 'type', 'bundle', 'feature', 'name']);

/**
 * The soft-delete marker: written by the writers and skipped by ConfigurationDAO, never a schema
 * field. So the static check leaves it out, and asks instead that a soft remove of the generic writer
 * has its rule and that a rule of it keeps it from a designer save.
 */
const SOFT_DELETE_MARKER = 'deleted';

/** Keys no schema lists but a writer might still persist — probed for every type. */
const EXTRA_CANDIDATES = ['deleted', 'root', 'color', 'strings', 'fields', 'x-unknown'];

/** Values a probe tries until one comes back as written: writers differ in what they call empty. */
const SENTINELS: Array<unknown> = ['sentinel', 7, true, ['sentinel'], { sentinel: true }];

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** One designer save, through the service that owns the type. */
interface IDesignerSave {
    verb: 'create' | 'update' | 'clear' | 'dock';
    /** What the save saves: every key of it reaches the params, see expectedParams. */
    document: IValues;
    /** Runs the save of the document through the owning service; TestSetup's stand-in for MigrationService records the operation. */
    run: (document: IValues) => Promise<unknown>;
    /** Keys of the document or the descriptor this save never sends. */
    notSent?: Exceptions;
    /** Why this save is not built the way its row says, by `toParams` or by hand: a create and an update of one row can differ. */
    builtOtherwise?: string;
    /** Why this save runs a place of the services' source that another save of its row runs already: it counts as no place of its own. */
    samePlaceAs?: string;
}

/** What builds the `ensure<Type>` params of a designer save of the type. */
type DesignerBuilder =
    | { kind: 'none'; why: string }
    | {
        kind: 'toParams' | 'hand';
        /** How many places of the services' source name the `ensure<Type>` action: one per save that names no samePlaceAs. */
        sites: number;
        saves: Array<IDesignerSave>;
    };

/**
 * What an update saves: another label, and another description where the document holds one, than its
 * create left, so a builder reading either from before the save does not send what the document holds.
 * Every other value is the create's.
 */
function updatedDocument(document: IValues): IValues {
    return { ...document, label: 'Updated', ...('description' in document ? { description: 'Updated' } : {}) };
}

/** The update's document with its description cleared to null, as a designer's string widget clears it. */
function clearedDescription(document: IValues): IValues {
    return { ...updatedDocument(document), description: null };
}

/** A clear of the description after the update, an update of its own: its builder sends the description the document held as null. */
function descriptionClear(document: IValues, update: IDesignerSave['run']): IDesignerSave {
    return { verb: 'clear', document: clearedDescription(document), run: update, samePlaceAs: 'a clear is an update of its own' };
}

/**
 * A row built by `toParams`: its service's create and update, the two places of the source that name its
 * action, and the update clearing the description where the document holds one.
 */
function throughToParams(document: IValues, create: IDesignerSave['run'], update: IDesignerSave['run']): DesignerBuilder {
    return {
        kind: 'toParams',
        sites: 2,
        saves: [
            { verb: 'create', document, run: create },
            { verb: 'update', document: updatedDocument(document), run: update },
            ...('description' in document ? [descriptionClear(document, update)] : []),
        ],
    };
}

/** How to probe one migration type, and which of its differences are deliberate. */
interface IKeyProbe {
    /** The params that find the probe document. */
    identity: IMigrationOperationParams;
    /** Extra params of the create path. */
    create: IMigrationOperationParams;
    file: string;
    document: (extra: Values) => string;
    /** The schema fields; default: those of the type's schema class. */
    schemaKeys?: () => Array<string>;
    /** Schema fields that are no key of the descriptor. */
    schemaOnly?: Exceptions;
    /** Descriptor keys that are no field of the schema: a designer save is asked for one only where its document holds it. */
    descriptorOnly?: Exceptions;
    /** Why the writer takes any param and the descriptor lists none. */
    passthrough?: string;
    /** Keys a probe asks for that the writer of a passthrough row keeps out: it has no rule that could say so. */
    notPassedThrough?: Exceptions;
    /** Keys besides the soft-delete marker a create never writes (`onCreate: 'omit'`). */
    notOnCreate?: Exceptions;
    /** Keys besides the soft-delete marker a designer save never sends (`param: false`). */
    notParam?: Exceptions;
    /** Keys `changeKindKeys` leaves out of the change detection. */
    notDetected?: Exceptions;
    /** Keys of a `toParams` row whose rule does not send them the way their schema field asks (`referenceRuleOf`). */
    notReference?: Exceptions;
    /** The key list a hook exports, which holds a key only that hook knows: it is the label and the rule keys. */
    hookKeys?: ReadonlyArray<string>;
    designer: DesignerBuilder;
}

/** A document type: `<bundle>/<row folder>/probe.<type>.yml`, found by name + bundle. */
function docProbe(type: ConfigTypeName, doc: FixtureHexName, probe: Omit<IKeyProbe, 'identity' | 'create' | 'file' | 'document'>): IKeyProbe {
    const { prefix, folder } = configTypeInfo(type);
    const hid = fixtureHid(prefix, doc);
    return {
        identity: { name: 'probe', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID },
        create: { _hid: hid },
        file: Path.posix.join(FIXTURE_BUNDLE, 'bundle' in folder ? folder.bundle : '', `probe.${type}.yml`),
        document: (extra) => yaml.dump({ _hid: hid, type, bundle: FIXTURE_BUNDLE_HID, name: 'probe', label: 'Probe', ...extra }),
        ...probe,
    };
}

const PROBE_ENTITY = fixtureHid('Entity', 'entity');
const PROBE_MENU = fixtureHid('Menu', 'menuDoc');
// The lists of the documents hold two items each, so a builder cutting or reordering one does not send what the document holds.
const PROBE_ACTIONS = [PROBE_MENU, fixtureHid('Menu', 'parentMenu')];
const PROBE_LAYOUTS = [
    { layout: fixtureHid('Layout', 'layoutDoc'), slots: [{ slotId: 'slot-top', element: { text: { body: 'A parcel' } } }, { slotId: 'slot-bottom', element: { text: { body: 'Its note' } } }] },
    { layout: fixtureHid('Layout', 'layoutSibling'), slots: [{ slotId: 'slot-side', element: { text: { body: 'Its route' } } }] },
];
const PROBE_CONTEXT_SCHEMA = { note: { type: 'field', fieldType: 'string', bundle: SYSTEM_BUNDLE, name: 'note', label: 'Note' } };

/** What the saves of the `toParams` rows run on: a value for every key a designer may send. */
const TIMELINE_DOCUMENT: IValues = {
    _hid: fixtureHid('Timeline', 'timeline'), type: 'timeline', bundle: SYSTEM_BUNDLE, name: 'parcels', label: 'Parcels', description: 'The history of a parcel',
    pageSize: 20, collapseThreshold: 5, collapseVisibleBefore: 2, collapseVisibleAfter: 1, target: PROBE_ENTITY, sources: { comments: true }, actions: PROBE_ACTIONS,
};

const FORM_DOCUMENT: IValues = {
    _hid: fixtureHid('Form', 'formDoc'), type: 'form', bundle: SYSTEM_BUNDLE, name: 'parcels', label: 'Parcels', description: 'Edit a parcel', headerTitle: 'A parcel',
    defaultLabelPlacement: 'left',
    entity: PROBE_ENTITY, layouts: PROBE_LAYOUTS, actions: PROBE_ACTIONS, actionLayout: ['save', 'cancel'], contextSchema: PROBE_CONTEXT_SCHEMA,
};

const DISPLAY_DOCUMENT: IValues = {
    _hid: fixtureHid('Display', 'displayDoc'), type: 'display', bundle: SYSTEM_BUNDLE, name: 'parcels', label: 'Parcels', description: 'Show a parcel', headerTitle: 'A parcel',
    defaultLabelPlacement: 'left', hideEmptyFields: true,
    entity: PROBE_ENTITY, layouts: PROBE_LAYOUTS, actions: PROBE_ACTIONS, contextSchema: PROBE_CONTEXT_SCHEMA,
};

const DASHBOARD_DOCUMENT: IValues = {
    _hid: fixtureHid('Dashboard', 'dashboard'), type: 'dashboard', bundle: SYSTEM_BUNDLE, name: 'parcels', label: 'Parcels', description: 'The parcels of today', layouts: PROBE_LAYOUTS,
};

const MENU_DOCUMENT: IValues = {
    _hid: PROBE_MENU, type: 'menu', bundle: SYSTEM_BUNDLE, name: 'parcels', label: 'Parcels', tabLabel: 'All', tooltip: 'All parcels', icon: 'inventory', weight: 3,
    parent: fixtureHid('Menu', 'parentMenu'), hiddenInLeftSidebar: true, action: { custom: 'parcels' }, prefill: [{ field: 'note', source: '{{contentId}}' }, { field: 'width', source: '{{width}}' }],
};

const PERSONA_DOCUMENT: IValues = {
    _hid: fixtureHid('Persona', 'persona'), type: 'persona', bundle: SYSTEM_BUNDLE, name: 'parcels', label: 'Parcels', description: 'Handles the parcels', icon: 'inventory', color: '#336699',
    weight: 3, primaryMenu: PROBE_MENU,
};

const FIELD_WIDGET_DOCUMENT: IValues = {
    _hid: fixtureHid('FieldWidget', 'fieldWidget'), type: 'fieldWidget', bundle: SYSTEM_BUNDLE, name: 'parcels', label: 'Parcels', description: 'A note of a parcel',
    // A code widget type of string fields, without a configuration schema: the schema's build looks both up.
    widgetType: 'FieldWidgetType.61e53d8783cb2a7fa58547c1', forField: fixtureHid('Field__string', 'noteField'), configuration: { probe: true },
};

const WORKFLOW_DOCUMENT: IValues = {
    _hid: fixtureHid('Workflow', 'workflow'), type: 'workflow', bundle: SYSTEM_BUNDLE, name: 'parcels', label: 'Parcels', description: 'Reminds of a parcel', icon: 'bolt', debug: true, disabled: true,
    cancellable: true, concurrency: { policy: 'drop' }, priority: 'background', timeout: 30, runAs: fixtureHid('Content__system__users', 'user'),
    nodes: [{ id: 'start', nodeType: 'NodeTypeMeta.60bd8989fbb09614608860b6' }, { id: 'end', nodeType: 'NodeTypeMeta.60bebe3cbe2e9d6da93ce844' }, { id: 'done', nodeType: 'NodeTypeMeta.60bebe3cbe2e9d6da93ce844' }],
    edges: [{ from: 'start', to: 'end' }, { from: 'start', to: 'done' }],
};

const LAYOUT_DOCUMENT: IValues = {
    _hid: fixtureHid('Layout', 'layoutDoc'), type: 'layout', bundle: SYSTEM_BUNDLE, name: 'parcels', label: 'Parcels',
    root: { id: 'root-region', layout: 'stack', elements: [{ slot: { id: 'slot-top' } }, { slot: { id: 'slot-bottom' } }] },
    sidebarRail: { enabled: true, sections: [{ id: 'timeline', label: 'Activity', icon: 'history' }] },
};

const VIEW_DOCUMENT: IValues = {
    _hid: fixtureHid('View', 'viewDoc'), type: 'view', bundle: SYSTEM_BUNDLE, name: 'parcels', label: 'Parcels',
    description: 'All parcels', entity: fixtureHid('Entity', 'entity'), viewType: { table: { columns: [{ field: fixtureHid('Field__string', 'field') }, { field: fixtureHid('Field__string', 'widthField') }] } }, actions: PROBE_ACTIONS,
    defaultFilter: '{}', defaultSort: '{"createdAt":-1}', defaultLimit: 25, predefinedFilters: [{ label: 'Open', filter: '{}' }, { label: 'Late', filter: '{"late":true}' }],
};

const ASSET_TYPE_DOCUMENT: IValues = {
    _hid: fixtureHid('AssetType', 'assetType'), type: 'assetType', bundle: SYSTEM_BUNDLE, name: 'deliveryNotes', label: 'Delivery notes',
    description: 'Signed delivery notes', allowed: { extensions: ['pdf', 'png'] }, fields: { note: fixtureHid('Field__string', 'noteField') }, viewer: { internal: { kind: 'pdf' } },
    previewService: { app: fixtureHid('App', 'app'), endpoint: 'preview' }, constraints: { maxBytes: 1024 }, versioning: { mode: 'none' },
};

const BUNDLE_DOCUMENT: IValues = {
    _hid: fixtureHid('Bundle', 'secondBundle'), type: 'bundle', name: 'parcels', label: 'Parcels', description: 'The parcels', icon: 'inventory',
    // A save never sends `requires` (param: false). The document holds a list, so every save of the row runs with one and must leave it out.
    requires: [{ bundle: FIXTURE_BUNDLE_HID, label: 'Safety net' }],
};

const ENTITY_DOCUMENT: IValues = {
    _hid: fixtureHid('Entity', 'entity'), type: 'entity', bundle: SYSTEM_BUNDLE, name: 'parcel', label: 'Parcel', description: 'A parcel', fields: {},
    disableTenantScope: true, disableVersionSnapshot: true, disableVersion: true, versionSquashWindowMinutes: 5,
    defaultMenu: fixtureHid('Menu', 'menuDoc'), defaultDisplay: fixtureHid('Display', 'displayDoc'), defaultReferenceLabel: 'A parcel', search: { enabled: true },
};

const FIELD_DOCUMENT: IValues = {
    _hid: fixtureHid('Field__string', 'noteField'), type: 'field', fieldType: 'string', bundle: SYSTEM_BUNDLE, name: 'note', label: 'Note', description: 'A note', optional: true,
    // A setting no builder names: only passing the field's values through carries it.
    index: true,
};

/** The entity a new field docks on, kept apart from the one the entity row saves. */
const DOCK_ENTITY_DOCUMENT: IValues = { ...ENTITY_DOCUMENT, _hid: fixtureHid('Entity', 'secondEntity'), name: 'docks' };

const ENTITY_NOT_SENT: Exceptions = { fields: 'the field operations of the save own the map: it is never sent whole' };

const updateEntity: IDesignerSave['run'] = (document) => EntityService.getInstance().updateEntity(String(document._hid), document as IEntity);

const updateTimeline: IDesignerSave['run'] = (document) => TimelineConfigService.getInstance().updateTimeline(String(document._hid), document as ITimeline);

const updateField: IDesignerSave['run'] = (document) => FieldService.getInstance().updateField(String(document._hid), document as Parameters<FieldService['updateField']>[1]);

const updateView: IDesignerSave['run'] = (document) => ViewService.getInstance().updateView(String(document._hid), document as IView);

const updateAssetType: IDesignerSave['run'] = (document) => AssetTypeService.getInstance().updateAssetType(String(document._hid), document as IAssetType);

const updateBundle: IDesignerSave['run'] = (document) => BundleService.getInstance().updateBundle(String(document._hid), document as IBundle);

/**
 * Every migration type, each with its deliberate differences. A newly registered one fails until it
 * has its row. The saves of a row run in order, an update on what its create left.
 */
const KEY_PROBES: Record<string, IKeyProbe> = {
    timeline: docProbe('timeline', 'timeline', {
        designer: {
            kind: 'toParams',
            sites: 2,
            saves: [
                { verb: 'create', document: TIMELINE_DOCUMENT, run: (document) => TimelineConfigService.getInstance().createTimeline(document as ITimeline) },
                { verb: 'update', document: updatedDocument(TIMELINE_DOCUMENT), run: updateTimeline },
                // A count and the description cleared in the designer travel as null, so the yml loses them as the document did.
                { verb: 'clear', document: { ...clearedDescription(TIMELINE_DOCUMENT), pageSize: null }, run: updateTimeline, samePlaceAs: 'a clear is an update of its own' },
            ],
        },
        notReference: { actions: "sent as the schema's build hands the list on, hid strings, as its former hand-written builder did: the form and the display map theirs (reference: 'each'), the timeline never has" },
    }),
    form: docProbe('form', 'formDoc', {
        designer: throughToParams(
            FORM_DOCUMENT,
            (document) => FormService.getInstance().createForm(document as IForm),
            (document) => FormService.getInstance().updateForm(String(document._hid), document as IForm),
        ),
    }),
    display: docProbe('display', 'displayDoc', {
        designer: throughToParams(
            DISPLAY_DOCUMENT,
            (document) => DisplayService.getInstance().createDisplay(document as IDisplay),
            (document) => DisplayService.getInstance().updateDisplay(String(document._hid), document as IDisplay),
        ),
    }),
    dashboard: docProbe('dashboard', 'dashboard', {
        designer: throughToParams(
            DASHBOARD_DOCUMENT,
            (document) => DashboardService.getInstance().createDashboard(document as IDashboard),
            (document) => DashboardService.getInstance().updateDashboard(String(document._hid), document as IDashboard),
        ),
    }),
    menu: docProbe('menu', 'menuDoc', {
        designer: throughToParams(
            MENU_DOCUMENT,
            (document) => MenuService.getInstance().createMenu(document as IMenu),
            (document) => MenuService.getInstance().updateMenu(String(document._hid), document as IMenu),
        ),
    }),
    persona: docProbe('persona', 'persona', {
        designer: throughToParams(
            PERSONA_DOCUMENT,
            (document) => PersonaService.getInstance().createPersona(document as IPersona),
            (document) => PersonaService.getInstance().updatePersona(String(document._hid), document as IPersona),
        ),
    }),
    fieldWidget: docProbe('fieldWidget', 'fieldWidget', {
        designer: throughToParams(
            FIELD_WIDGET_DOCUMENT,
            (document) => FieldWidgetService.getInstance().createFieldWidget(document as IFieldWidget),
            (document) => FieldWidgetService.getInstance().updateFieldWidget(String(document._hid), document as IFieldWidget),
        ),
    }),
    workflow: docProbe('workflow', 'workflow', {
        designer: throughToParams(
            WORKFLOW_DOCUMENT,
            (document) => WorkflowConfigService.getInstance().createWorkflow(document as IWorkflow),
            (document) => WorkflowConfigService.getInstance().updateWorkflow(String(document._hid), document as IWorkflow),
        ),
    }),
    layout: docProbe('layout', 'layoutDoc', {
        designer: throughToParams(
            LAYOUT_DOCUMENT,
            (document) => LayoutService.getInstance().createLayout(document as ILayout),
            (document) => LayoutService.getInstance().updateLayout(String(document._hid), document as ILayout),
        ),
        schemaOnly: { template: "the marker of the system layouts, read by LayoutService's read-only guard: persisting it from a designer would have a side effect on that guard" },
        descriptorOnly: { root: 'the layout tree: LayoutSchema adds its fields per document at build time, so it is no static field' },
    }),
    layoutEmbedded: docProbe('layoutEmbedded', 'layoutEmbedded', {
        designer: { kind: 'none', why: 'delivered as yml; LayoutService loads it with the layouts and offers no save' },
    }),
    fieldWidgetType: docProbe('fieldWidgetType', 'fieldWidgetType', {
        designer: { kind: 'none', why: 'delivered as yml or by an app; FieldWidgetTypeService offers no save' },
    }),
    counter: docProbe('counter', 'counter', {
        designer: { kind: 'none', why: 'delivered as yml; CounterService reads the definitions and offers no save' },
    }),
    view: docProbe('view', 'viewDoc', {
        designer: {
            kind: 'hand',
            sites: 2,
            saves: [
                {
                    verb: 'create',
                    document: VIEW_DOCUMENT,
                    run: (document) => ViewService.getInstance().createView(document as IView),
                    // A designer creates a view first and picks the rest afterwards, through an update.
                    notSent: Object.fromEntries(['viewType', 'actions', 'defaultFilter', 'defaultSort', 'defaultLimit', 'predefinedFilters'].map((key) => [
                        key, 'a create sends only the description and the entity: sending the rest would add keys to the yml of every view created',
                    ])),
                },
                { verb: 'update', document: updatedDocument(VIEW_DOCUMENT), run: updateView },
                descriptionClear(VIEW_DOCUMENT, updateView),
            ],
        },
    }),
    assetType: docProbe('assetType', 'assetType', {
        designer: {
            kind: 'hand',
            sites: 2,
            saves: [
                { verb: 'create', document: ASSET_TYPE_DOCUMENT, run: (document) => AssetTypeService.getInstance().createAssetType(document as IAssetType) },
                { verb: 'update', document: updatedDocument(ASSET_TYPE_DOCUMENT), run: updateAssetType },
                descriptionClear(ASSET_TYPE_DOCUMENT, updateAssetType),
            ],
        },
    }),
    bundle: {
        identity: { name: 'parcels' },
        create: { _hid: fixtureHid('Bundle', 'secondBundle') },
        file: 'parcels/parcels.bundle.yml',
        document: (extra) => yaml.dump({ _hid: fixtureHid('Bundle', 'secondBundle'), type: 'bundle', name: 'parcels', label: 'Parcels', ...extra }),
        descriptorOnly: { color: 'written and detected by ensureBundle, but BundleSchema has no color field (dropped at build)' },
        notParam: { requires: 'maintained by hand in the yml. BundleService builds a save without it, so a save leaves the list alone' },
        designer: {
            kind: 'hand',
            sites: 2,
            saves: [
                { verb: 'create', document: BUNDLE_DOCUMENT, run: (document) => BundleService.getInstance().createBundle(document as IBundle) },
                { verb: 'update', document: updatedDocument(BUNDLE_DOCUMENT), run: updateBundle },
                descriptionClear(BUNDLE_DOCUMENT, updateBundle),
            ],
        },
    },
    entity: {
        identity: { name: 'parcel', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID },
        create: { _hid: fixtureHid('Entity', 'entity') },
        file: `${FIXTURE_BUNDLE}/entities/parcel.entity.yml`,
        document: (extra) => yaml.dump({
            _hid: fixtureHid('Entity', 'entity'), type: 'entity', bundle: FIXTURE_BUNDLE_HID, name: 'parcel', label: 'Parcel', fields: {}, ...extra,
        }),
        schemaOnly: { fields: 'deliberate: the map is rebuilt additively by ensureField and ensureFieldInEntity, never written wholesale (ENTITY_KEYS)' },
        hookKeys: ENTITY_KEYS,
        designer: {
            kind: 'hand',
            sites: 1,
            saves: [
                {
                    verb: 'create',
                    document: ENTITY_DOCUMENT,
                    run: (document) => EntityService.getInstance().createEntity(document as IEntity),
                    notSent: { fields: 'a create sends ensureEntity alone, which starts the map empty, and no field operation: a map handed to a create never reaches the yml, so its document holds an empty one' },
                },
                { verb: 'update', document: updatedDocument(ENTITY_DOCUMENT), run: updateEntity, notSent: ENTITY_NOT_SENT, samePlaceAs: 'create and update share one builder, EntityService._entityOperation' },
                // A reference and the description cleared in the designer travel as null, so the yml loses them as the document did.
                { verb: 'clear', document: { ...clearedDescription(ENTITY_DOCUMENT), defaultMenu: null }, run: updateEntity, notSent: ENTITY_NOT_SENT, samePlaceAs: 'a clear is an update of its own' },
            ],
        },
    },
    field: {
        identity: { _hid: fixtureHid('Field__string', 'noteField'), name: 'note', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID, fieldType: 'string' },
        create: {},
        file: `${FIXTURE_BUNDLE}/fields/note.field.yml`,
        document: (extra) => yaml.dump({
            _hid: fixtureHid('Field__string', 'noteField'), type: 'field', fieldType: 'string', bundle: FIXTURE_BUNDLE_HID, name: 'note', label: 'Note', ...extra,
        }),
        // A prefix family has no schema of its own, and a member's holds no fields, only its Joi keys:
        // those of the string field stand for what every member shares.
        schemaKeys: () => Object.keys(FieldString.schemaRaw.describe().keys),
        passthrough: 'a standalone field passes every param through that is not in FIELD_EXCLUDE_KEYS (the field writers and fieldChangeKind read it), so anything persists',
        designer: {
            kind: 'hand',
            sites: 3,
            saves: [
                { verb: 'create', document: FIELD_DOCUMENT, run: (document) => FieldService.getInstance().createField(document as Parameters<FieldService['createField']>[0]) },
                { verb: 'update', document: updatedDocument(FIELD_DOCUMENT), run: updateField },
                {
                    // EntityService docks a new field on an entity with its identity only, under the label
                    // its update left. Naming the entity is what takes it into the entity's `fields` map.
                    verb: 'dock',
                    document: { ..._.pick(updatedDocument(FIELD_DOCUMENT), ['_hid', 'name', 'fieldType', 'label', 'bundle']), entity: DOCK_ENTITY_DOCUMENT.name, entityHid: DOCK_ENTITY_DOCUMENT._hid },
                    notSent: { bundleHid: "a dock names the bundle only: ensureField looks its hid up, and entityHid says what the operation changes" },
                    run: async () => {
                        await EntityService.getInstance().createEntity(DOCK_ENTITY_DOCUMENT as IEntity);
                        return EntityService.getInstance().updateEntity(String(DOCK_ENTITY_DOCUMENT._hid), { ...DOCK_ENTITY_DOCUMENT, fields: { [String(FIELD_DOCUMENT.name)]: String(FIELD_DOCUMENT._hid) } } as IEntity);
                    },
                },
                // The docked field updated: its keys still go to its own yml. Naming the entity would
                // send the writer to the entity's map instead, which holds the field already and is skipped.
                {
                    verb: 'update',
                    document: { ...FIELD_DOCUMENT, label: 'Docked' },
                    run: updateField,
                    samePlaceAs: 'the update runs twice, before the dock and after it, for the entity a field sits on can change what an update sends',
                },
            ],
        },
    },
    feature: {
        identity: { name: 'probe', bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID },
        create: { _hid: fixtureHid('Feature', 'feature') },
        // A feature lies in a folder of its own below `features`, so no docProbe.
        file: `${FIXTURE_BUNDLE}/features/probe/probe.feature.yml`,
        document: (extra) => yaml.dump({ _hid: fixtureHid('Feature', 'feature'), type: 'feature', bundle: FIXTURE_BUNDLE_HID, name: 'probe', label: 'Probe', ...extra }),
        designer: { kind: 'none', why: 'maintained by hand in the yml or delivered by an app; FeatureService offers no save' },
    },
    translation: {
        identity: { bundle: FIXTURE_BUNDLE, bundleHid: FIXTURE_BUNDLE_HID, language: 'de' },
        create: { _hid: fixtureHid('Translation', 'translationDe') },
        file: `${FIXTURE_BUNDLE}/translation.${FIXTURE_BUNDLE}.de.yml`,
        document: (extra) => yaml.dump({
            _hid: fixtureHid('Translation', 'translationDe'), type: 'translation', bundle: FIXTURE_BUNDLE_HID, language: 'de', strings: {}, ...extra,
        }),
        descriptorOnly: { strings: 'merged by ensureTranslation; TranslationSchema validates strings outside its fields (Joi pattern)' },
        designer: { kind: 'none', why: 'delivered as yml or by an app; TranslationService offers no save' },
    },
};

/** The shape of a rule that carries a quirk; a rule's `createDefault` as the value it creates. */
interface IRuleQuirk {
    keepEmpty?: Emptiness;
    onCreate?: Exclude<IConfigKeyRule['onCreate'], 'truthy'>;
    createDefault?: unknown;
}

/** An update deletes the key for the shape, a create leaves it out. */
const clearedAs = (shape: Emptiness): IRuleQuirk => ({ keepEmpty: shape, onCreate: shape });

/** The soft-delete marker on most types: a delivered soft-deleted document is created live. */
const LIVE_ON_CREATE: IRuleQuirk = { onCreate: 'omit' };

const WRITES_DEFINED: IRuleQuirk = { onCreate: 'defined' };

/** A description: an update deletes the key for a cleared one (null or ""), so a description cleared in a designer leaves the yml. */
const CLEARED_DESCRIPTION: IRuleQuirk = { keepEmpty: 'nullOrEmptyString' };

/**
 * Every rule that carries a quirk, per type; a rule not listed has the default shape. The generic
 * writer reads the very rules these checks read, so a changed shape shows nowhere else in this spec:
 * it changes what the ymls of a type hold, so it changes here on purpose or not at all.
 */
const RULE_QUIRKS: Record<string, Record<string, IRuleQuirk>> = {
    timeline: {
        description: CLEARED_DESCRIPTION,
        pageSize: clearedAs('nullOrEmptyString'), collapseThreshold: clearedAs('nullOrEmptyString'),
        collapseVisibleBefore: clearedAs('nullOrEmptyString'), collapseVisibleAfter: clearedAs('nullOrEmptyString'),
        deleted: LIVE_ON_CREATE,
    },
    // herp-ui's host presentation defaults: a create leaves an unset one out, an update deletes a cleared one;
    // hideEmptyFields is stored only as true.
    form: {
        description: CLEARED_DESCRIPTION, contextSchema: clearedAs('noKeys'), deleted: LIVE_ON_CREATE,
        defaultLabelPlacement: clearedAs('nullOrEmptyString'),
    },
    display: {
        description: CLEARED_DESCRIPTION, contextSchema: clearedAs('noKeys'), deleted: LIVE_ON_CREATE,
        defaultLabelPlacement: clearedAs('nullOrEmptyString'), hideEmptyFields: { keepEmpty: 'falsy' },
    },
    dashboard: { description: CLEARED_DESCRIPTION, deleted: LIVE_ON_CREATE },
    menu: { weight: { createDefault: 0 }, action: { createDefault: {} }, prefill: clearedAs('notNonEmptyArray'), deleted: LIVE_ON_CREATE },
    persona: { description: CLEARED_DESCRIPTION, weight: { createDefault: 0 }, deleted: LIVE_ON_CREATE },
    fieldWidget: { description: CLEARED_DESCRIPTION, deleted: LIVE_ON_CREATE },
    workflow: {
        description: clearedAs('workflowEmpty'), icon: clearedAs('workflowEmpty'), debug: clearedAs('workflowEmpty'), disabled: clearedAs('workflowEmpty'),
        cancellable: clearedAs('workflowEmpty'), concurrency: clearedAs('workflowEmpty'), priority: clearedAs('workflowEmpty'), timeout: clearedAs('workflowEmpty'), runAs: clearedAs('workflowEmpty'),
        nodes: clearedAs('workflowEmpty'), edges: clearedAs('workflowEmpty'),
        deleted: LIVE_ON_CREATE,
    },
    layoutEmbedded: { description: WRITES_DEFINED, embeddedType: WRITES_DEFINED },
    fieldWidgetType: {
        description: clearedAs('nullOrEmptyString'), widgetType: clearedAs('nullOrEmptyString'), forFieldsOf: clearedAs('nullOrEmptyString'),
        configurationSchema: clearedAs('nullOrEmptyString'), exampleConfiguration: clearedAs('nullOrEmptyString'), multiple: clearedAs('nullOrEmptyString'),
        systemOnly: clearedAs('nullOrEmptyString'), source: clearedAs('nullOrEmptyString'), frame: clearedAs('nullOrEmptyString'),
        labelPlacement: clearedAs('nullOrEmptyString'),
    },
    counter: { period: clearedAs('nullOrEmptyString'), start: clearedAs('nullOrEmptyString'), kind: clearedAs('nullOrEmptyString'), deleted: LIVE_ON_CREATE },
    view: {
        description: CLEARED_DESCRIPTION,
        defaultFilter: { keepEmpty: 'falsy' }, defaultSort: { keepEmpty: 'falsy' }, defaultLimit: WRITES_DEFINED,
        predefinedFilters: clearedAs('notNonEmptyArray'), deleted: LIVE_ON_CREATE,
    },
    assetType: {
        allowed: WRITES_DEFINED,
        // The only type a create writes it for: a delivered soft-deleted asset type is created deleted.
        deleted: WRITES_DEFINED,
        description: { keepEmpty: 'falsyOrNoKeys', onCreate: 'defined' }, fields: { keepEmpty: 'falsyOrNoKeys', onCreate: 'defined' },
        viewer: { keepEmpty: 'falsyOrNoKeys', onCreate: 'defined' }, previewService: { keepEmpty: 'falsyOrNoKeys', onCreate: 'defined' },
        constraints: { keepEmpty: 'falsyOrNoKeys', onCreate: 'defined' }, versioning: { keepEmpty: 'falsyOrNoKeys', onCreate: 'defined' },
    },
    // Written by their hooks, which delete a cleared description; their resolvers hand a designer's clear on by this rule.
    // What the core of a bundle needs is kept only as a list with an entry.
    bundle: { description: CLEARED_DESCRIPTION, requires: clearedAs('notNonEmptyArray') },
    entity: { description: CLEARED_DESCRIPTION },
    // A cleared value equals a missing key: no description, not enabled by default (stored only as true), nothing needed.
    feature: { description: CLEARED_DESCRIPTION, enabledByDefault: { keepEmpty: 'falsy' }, requires: clearedAs('notNonEmptyArray') },
};

/**
 * The params a field's writers do not pass through into its yml, FIELD_EXCLUDE_KEYS. They map some of them
 * themselves (its type, label, optional and default); one a probe asks for that no writer maps is named
 * with its reason in notPassedThrough of the row as well. A field save sending one beyond its document, but
 * its type, fails: it changes what the writer does, as `entity` takes the field to an entity's map.
 * `delivery` says how an operation of a delivery is applied (lists merge, a dock writes nothing else).
 * `feature` names the feature the field belongs to: every writer sets or deletes that key by one rule
 * (keyRules.applyFeatureKey), so a cleared one is never copied into the yml.
 */
const NOT_PASSED_THROUGH = ['_hid', '_sourcePath', 'bundle', 'bundleHid', 'default', 'delivery', 'entity', 'feature', 'fieldType', 'label', 'name', 'optional', 'type'];


/**
 * Config types without a migration writer: the `dao` and `none` descriptors, and the runtime catalog
 * `untranslated`, which is no config type at all. A step that gives one a writer changes its row in
 * CONFIG_TYPES on purpose, and it moves to KEY_PROBES.
 */
const NON_MIGRATION_TYPES: Array<{ type: string; prefix: string; schema: boolean; persistence: string }> = [
    ...ConfigTypeRegistry.getInstance().list().filter((descriptor) => descriptor.persistence.kind !== 'migration').map((descriptor) => ({
        type: descriptor.type, prefix: descriptor.prefix, schema: Boolean(descriptor.schema), persistence: `persistence "${descriptor.persistence.kind}"`,
    })),
    {
        type: 'untranslated', prefix: 'Untranslated', schema: false,
        persistence: 'runtime catalog: TranslationService.flushUntranslated writes <config root>/untranslated.<language>.yml through FileAdapter; Translation.<hex> hids, no bundle',
    },
];

const MIGRATION_DESCRIPTORS = ConfigTypeRegistry.getInstance().list().filter((descriptor) => descriptor.persistence.kind === 'migration');


/** Every migration action, so the supports() table below is complete (checked by `tsc`). */
const ALL_ACTIONS = [
    'ensureBundle', 'removeBundle',
    'ensureEntity', 'createEntity', 'removeEntity', 'renameEntity',
    'ensureField', 'ensureFieldInEntity', 'addField', 'removeField', 'renameField', 'changeFieldType', 'setDefault',
    'ensureMenu', 'removeMenu', 'ensurePersona', 'removePersona', 'ensureLayout', 'removeLayout',
    'ensureLayoutEmbedded', 'removeLayoutEmbedded', 'ensureForm', 'removeForm', 'ensureView', 'removeView',
    'ensureDisplay', 'removeDisplay', 'ensureDashboard', 'removeDashboard', 'ensureAssetType', 'removeAssetType',
    'ensureFieldWidgetType', 'removeFieldWidgetType', 'ensureFieldWidget', 'removeFieldWidget',
    'ensureTimeline', 'removeTimeline', 'ensureWorkflow', 'removeWorkflow', 'ensureTranslation', 'removeTranslation',
    'ensureCounter', 'removeCounter',
    'ensureFeature', 'removeFeature',
    'removeConfigurationListEntry',
    'script', 'databaseScript',
] as const satisfies ReadonlyArray<MigrationAction>;

/** Compile-time: fails `tsc` when MigrationAction gains an action this table does not list. */
type UnlistedAction = Exclude<MigrationAction, (typeof ALL_ACTIONS)[number]>;
const EVERY_ACTION_LISTED: [UnlistedAction] extends [never] ? true : false = true;

/** The actions the config adapter does not run — the database adapter's. */
const NOT_CONFIG_ACTIONS = new Set<MigrationAction>(['script', 'databaseScript']);


// ── helpers ───────────────────────────────────────────────────────────

function minus(a: Iterable<string>, b: Iterable<string>): Array<string> {
    const without = new Set(b);
    return [...a].filter((key) => !without.has(key)).sort();
}

function persistenceOf(descriptor: IConfigTypeDescriptor): IMigrationPersistence {
    if (descriptor.persistence.kind !== 'migration') {
        throw new Error(`"${descriptor.type}" is no migration type`);
    }
    return descriptor.persistence;
}

function ruleKeysOf(descriptor: IConfigTypeDescriptor): Array<string> {
    return persistenceOf(descriptor).keys.map((rule) => rule.key);
}

function ensureActionOf(descriptor: IConfigTypeDescriptor): MigrationAction {
    return `ensure${_.upperFirst(descriptor.type)}` as MigrationAction;
}

function probeOf(type: string): IKeyProbe {
    const probe = KEY_PROBES[type];
    if (!probe) {
        throw new Error(`Config type "${type}" is a migration type, but KEY_PROBES of configKeys.conformance.spec.ts holds no row of it: add one that finds a document of it and names its deliberate differences.`);
    }
    return probe;
}

function schemaFieldsOf(descriptor: IConfigTypeDescriptor): Record<string, Field> {
    const schema = SchemaService.getInstance().getSchema(descriptor.type as never) as SchemaBase | undefined;
    if (!schema) {
        throw new Error(`no schema for ${descriptor.type}`);
    }
    return schema.fields;
}

function schemaKeysOf(descriptor: IConfigTypeDescriptor, probe: IKeyProbe): Array<string> {
    return probe.schemaKeys ? probe.schemaKeys() : Object.keys(schemaFieldsOf(descriptor));
}

function identityKeysOf(descriptor: IConfigTypeDescriptor): Set<string> {
    return new Set([...IDENTITY_KEYS, ...persistenceOf(descriptor).identity]);
}

/** A failure telling whoever changed a schema, a descriptor or a builder what to do about it. */
function expectConforms(type: string, differences: Array<string>): void {
    if (differences.length > 0) {
        throw new Error([
            `Config type "${type}" does not conform:`,
            ...differences.map((difference) => `  - ${difference}`),
            KEY_PROBES[type]?.passthrough
                ? `Its writer takes any param, so ${type}.configType.ts lists no key rules. A key the writer deliberately keeps out is pinned in NOT_PASSED_THROUGH and, where a probe asks for it, named with its reason in notPassedThrough of its row in KEY_PROBES of configKeys.conformance.spec.ts, and a new key gets a value in the document its row saves there.`
                : `A persisted key has its rule in ${type}.configType.ts (persistence.keys), which the generic writer and toParams read; a hook or a hand-written builder has to handle it as well. A key that deliberately is none, a rule that deliberately keeps a key from a create, a designer save or the change detection, or a save that deliberately leaves a key out (notSent), is named with its reason in KEY_PROBES of configKeys.conformance.spec.ts, and a new key gets a value in the document its row saves there. A rule's quirk is pinned in RULE_QUIRKS of the same spec.`,
        ].join('\n'));
    }
}

/** The differences not named as an exception, and the exceptions without a difference. */
function unnamedDifferences(found: Array<string>, exceptions: Exceptions | undefined, describe: (key: string) => string): Array<string> {
    const named = Object.keys(exceptions ?? {});
    return [
        ...minus(found, named).map(describe),
        ...minus(named, found).map((key) => `"${key}" is named as an exception, but no such difference is left: remove the exception`),
    ];
}

/** Whether a save of the row is built by `toParams`, so that its references are probed. */
function hasToParamsSave(designer: DesignerBuilder): boolean {
    return designer.kind === 'toParams' || (designer.kind === 'hand' && designer.saves.some((save) => save.builtOtherwise !== undefined));
}

/** What a row of KEY_PROBES names that no check could hold against a difference: an empty reason, or an exception the row cannot have. */
function exceptionDifferences(probe: IKeyProbe): Array<string> {
    const { designer } = probe;
    const reasonsOf = (table: string, exceptions: Exceptions | undefined): Array<[string, string]> => Object.entries(exceptions ?? {}).map(([key, reason]) => [`${table} "${key}"`, reason]);
    const reasons: Array<[string, string | undefined]> = [
        ...reasonsOf('schemaOnly', probe.schemaOnly), ...reasonsOf('descriptorOnly', probe.descriptorOnly), ...reasonsOf('notOnCreate', probe.notOnCreate),
        ...reasonsOf('notParam', probe.notParam), ...reasonsOf('notDetected', probe.notDetected), ...reasonsOf('notReference', probe.notReference),
        ...reasonsOf('notPassedThrough', probe.notPassedThrough),
        ['passthrough', probe.passthrough],
        ['why', designer.kind === 'none' ? designer.why : undefined],
        ...(designer.kind === 'none' ? [] : designer.saves).flatMap((save): Array<[string, string | undefined]> => [
            ...reasonsOf(`notSent of the ${save.verb}`, save.notSent), [`builtOtherwise of the ${save.verb}`, save.builtOtherwise], [`samePlaceAs of the ${save.verb}`, save.samePlaceAs],
        ]),
    ];
    return [
        ...reasons.filter(([, reason]) => reason?.trim() === '').map(([name]) => `${name} in KEY_PROBES names no reason: say why it is an exception, or remove it`),
        ...(hasToParamsSave(designer) ? [] : Object.keys(probe.notReference ?? {}).map((key) => `notReference names "${key}", but only a toParams row is checked for its references: remove the exception`)),
        ...(probe.passthrough ? [] : Object.keys(probe.notPassedThrough ?? {}).map((key) => `notPassedThrough names "${key}", but only a passthrough row passes its params through: remove the exception`)),
        ...(probe.passthrough ? Object.keys({ ...probe.schemaOnly, ...probe.descriptorOnly }).map((key) => `"${key}" is named between its schema and its descriptor, but a passthrough row compares neither: remove the exception`) : []),
    ];
}


// ── static: schema fields vs. descriptor keys ─────────────────────────

function staticDifferences(descriptor: IConfigTypeDescriptor, probe: IKeyProbe, schemaKeys: Array<string>): Array<string> {
    const persistence = persistenceOf(descriptor);
    const keys = ruleKeysOf(descriptor);

    const differences: Array<string> = [];
    const softByGenericWriter = persistence.remove === 'soft' && !persistence.hooks;
    if (softByGenericWriter && !keys.includes(SOFT_DELETE_MARKER)) {
        differences.push(`its remove is soft, but no key rule names "${SOFT_DELETE_MARKER}"`);
    }
    if (!softByGenericWriter && keys.includes(SOFT_DELETE_MARKER)) {
        differences.push(`a key rule names "${SOFT_DELETE_MARKER}", but the generic writer's soft remove does not apply to it`);
    }
    if (probe.passthrough) {
        return keys.length > 0 ? [...differences, `its writer takes any param, but its descriptor lists keys: ${keys.join(', ')}`] : differences;
    }

    const identity = identityKeysOf(descriptor);
    const fields = schemaKeys.filter((key) => !identity.has(key) && key !== 'label');
    const listed = keys.filter((key) => key !== SOFT_DELETE_MARKER);
    return [
        ...differences,
        ...unnamedDifferences(minus(fields, listed), probe.schemaOnly, (key) => `schema field "${key}" is no key of its descriptor`),
        ...unnamedDifferences(minus(listed, fields), probe.descriptorOnly, (key) => `descriptor key "${key}" is no field of its schema`),
    ];
}

/**
 * The rules that keep a key from a create, a designer save or the change detection. The generic writer
 * reads them too, so the writer's probe cannot tell a deliberate one from a mistake: besides the
 * soft-delete marker each has to be named.
 */
function ruleDifferences(descriptor: IConfigTypeDescriptor, probe: IKeyProbe, schemaKeys: Array<string>): Array<string> {
    const persistence = persistenceOf(descriptor);
    const besidesMarker = persistence.keys.filter((rule) => rule.key !== SOFT_DELETE_MARKER);
    const comparable = [...(schemaKeys.includes('label') ? ['label'] : []), ...ruleKeysOf(descriptor)];
    return [
        ...persistence.keys.filter((rule) => rule.key === SOFT_DELETE_MARKER && rule.param !== false).map(() => `the rule of "${SOFT_DELETE_MARKER}" lost param: false: a remove operation sets the marker and no designer save ever sends it, so give the rule param: false back`),
        ...unnamedDifferences(besidesMarker.filter((rule) => rule.onCreate === 'omit').map((rule) => rule.key), probe.notOnCreate, (key) => `the rule of "${key}" says onCreate: 'omit', so a create never writes it: only "${SOFT_DELETE_MARKER}" does that without a name`),
        ...unnamedDifferences(besidesMarker.filter((rule) => rule.param === false).map((rule) => rule.key), probe.notParam, (key) => `the rule of "${key}" says param: false, so a designer save never sends it and a designer's value never reaches the yml: only "${SOFT_DELETE_MARKER}" does that without a name`),
        ...unnamedDifferences(minus(comparable, persistence.changeKindKeys ?? comparable), probe.notDetected, (key) => `changeKindKeys leaves out "${key}", so a change of it alone is never detected and never written`),
    ];
}

/** The rules of a descriptor that carry a quirk, by key. */
function quirksOf(descriptor: IConfigTypeDescriptor): Record<string, IRuleQuirk> {
    const quirks: Record<string, IRuleQuirk> = {};
    for (const rule of persistenceOf(descriptor).keys) {
        const quirk: IRuleQuirk = {
            ...(rule.keepEmpty !== undefined && rule.keepEmpty !== true ? { keepEmpty: rule.keepEmpty } : {}),
            ...(rule.onCreate !== undefined && rule.onCreate !== 'truthy' ? { onCreate: rule.onCreate } : {}),
            ...(rule.createDefault ? { createDefault: rule.createDefault() } : {}),
        };
        if (!_.isEmpty(quirk)) {
            quirks[rule.key] = quirk;
        }
    }
    return quirks;
}

function quirkDifferences(descriptor: IConfigTypeDescriptor, pinned: Record<string, IRuleQuirk> = RULE_QUIRKS[descriptor.type] ?? {}): Array<string> {
    const found = quirksOf(descriptor);
    return [...new Set([...Object.keys(found), ...Object.keys(pinned)])].sort()
        .filter((key) => !_.isEqual(found[key], pinned[key]))
        .map((key) => `the rule of "${key}" has the shape ${JSON.stringify(found[key] ?? {})}, RULE_QUIRKS pins ${JSON.stringify(pinned[key] ?? {})}: it decides what an empty or a missing value does to the yml, so change the pin only on purpose`);
}

/** The key list a hook exports against the rules: what the probing misses, a key only the hook knows. */
function hookKeyDifferences(descriptor: IConfigTypeDescriptor, probe: IKeyProbe): Array<string> {
    if (!probe.hookKeys) {
        return [];
    }
    const keys = ruleKeysOf(descriptor);
    return [
        ...minus(probe.hookKeys, ['label', ...keys]).map((key) => `its hook's exported key list holds "${key}", which no key rule names`),
        ...minus(keys, probe.hookKeys).map((key) => `key rule "${key}" is missing from its hook's exported key list, so the hook does not persist it`),
    ];
}


// ── behavioural: the writer and the change detection, by probing ──────

function documentOf(raw: string | undefined): Values {
    if (raw === undefined) {
        return {};
    }
    const [document] = yaml.loadAll(raw) as Array<Values>;
    return document ?? {};
}

/** Whether the key lands for a sentinel; a writer's error goes into `errors`, for a key not landing proves nothing then. */
async function persistedOnUpdate(tree: ConfigTree, ensure: MigrationAction, probe: IKeyProbe, key: string, errors: Array<string>): Promise<boolean> {
    for (const sentinel of SENTINELS) {
        await tree.write({ [probe.file]: probe.document({ [key]: undefined }) });
        const outcome = await tree.apply(ensure, { ...probe.identity, [key]: sentinel });
        if (outcome !== 'ok') {
            errors.push(`the writer on an update of "${key}" answers ${outcome}`);
        }
        if (_.isEqual(documentOf(await tree.read(probe.file))[key], sentinel)) {
            return true;
        }
    }
    return false;
}

async function persistedOnCreate(tree: ConfigTree, ensure: MigrationAction, probe: IKeyProbe, key: string, errors: Array<string>): Promise<boolean> {
    for (const sentinel of SENTINELS) {
        await tree.remove(probe.file);
        const outcome = await tree.apply(ensure, { ...probe.create, ...probe.identity, [key]: sentinel });
        if (outcome !== 'ok') {
            errors.push(`the writer on a create of "${key}" answers ${outcome}`);
        }
        if (_.isEqual(documentOf(await tree.read(probe.file))[key], sentinel)) {
            return true;
        }
    }
    return false;
}

async function detected(tree: ConfigTree, ensure: MigrationAction, probe: IKeyProbe, key: string): Promise<boolean> {
    await tree.write({ [probe.file]: probe.document({ [key]: undefined }) });
    for (const sentinel of SENTINELS) {
        if (await tree.classify(ensure, { ...probe.identity, [key]: sentinel }) === 'update') {
            return true;
        }
    }
    return false;
}

/** What the probes of a passthrough row found: it has no rules to say anything, so every key lands, but the ones it names. */
function passedThroughDifferences(what: string, asked: Array<string>, found: Array<string>, probe: IKeyProbe): Array<string> {
    return unnamedDifferences(minus(asked, found), probe.notPassedThrough, (key) => `${what} misses "${key}", though its writer takes any param`);
}

/** The keys a probe asks a writer for. */
function writerCandidates(descriptor: IConfigTypeDescriptor, probe: IKeyProbe): Array<string> {
    const identity = identityKeysOf(descriptor);
    return [...new Set([...schemaKeysOf(descriptor, probe), ...ruleKeysOf(descriptor), ...EXTRA_CANDIDATES])].filter((key) => !identity.has(key));
}

/**
 * What the writer of the type's `ensure` action does, against what the given descriptor says it does:
 * whether a key lands at all for one of the SENTINELS. What it does with an empty value is not probed.
 */
async function writerDifferences(descriptor: IConfigTypeDescriptor, probe: IKeyProbe): Promise<Array<string>> {
    const persistence = persistenceOf(descriptor);
    const ensure = ensureActionOf(descriptor);
    const schemaKeys = schemaKeysOf(descriptor, probe);
    const candidates = writerCandidates(descriptor, probe);

    const update: Array<string> = [];
    const create: Array<string> = [];
    const changes: Array<string> = [];
    const errors: Array<string> = [];
    const tree = await ConfigTree.create();
    try {
        for (const key of candidates) {
            if (await persistedOnUpdate(tree, ensure, probe, key, errors)) {
                update.push(key);
            }
            if (await persistedOnCreate(tree, ensure, probe, key, errors)) {
                create.push(key);
            }
            if (await detected(tree, ensure, probe, key)) {
                changes.push(key);
            }
        }
    } finally {
        await tree.dispose();
    }

    // The label is no key rule: every writer of a type that has one handles it alike.
    const label = schemaKeys.includes('label') ? ['label'] : [];
    const writesOnCreate = (rule: IConfigKeyRule): boolean => rule.onCreate !== 'omit';
    const compare = (what: string, found: Array<string>, said: Array<string>): Array<string> => (probe.passthrough
        ? passedThroughDifferences(what, candidates, found, probe)
        : [
            ...minus(said, found).map((key) => `${what} misses "${key}", which its key rules say it has`),
            ...minus(found, said).map((key) => `${what} has "${key}", which no key rule says`),
        ]);
    return [
        ...new Set(errors),
        ...compare('the writer on an update', update, [...label, ...ruleKeysOf(descriptor)]),
        ...compare('the writer on a create', create, [...label, ...persistence.keys.filter(writesOnCreate).map((rule) => rule.key)]),
        ...compare('the change detection', changes, [...(persistence.changeKindKeys ?? [...label, ...ruleKeysOf(descriptor)])]),
    ];
}

/**
 * What the writer of a field named with an entity creates, addFieldToEntity with its own copy of the
 * passthrough: whether a key lands there as on the standalone path, `default` under the name the yml
 * holds it by, and whether the entity's `fields` map gets the field, which is what the path is for.
 */
async function dockedCreateDifferences(descriptor: IConfigTypeDescriptor, probe: IKeyProbe, entity: IKeyProbe): Promise<Array<string>> {
    const [sentinel] = SENTINELS;
    const passedThrough = minus(writerCandidates(descriptor, probe), Object.keys(probe.notPassedThrough ?? {}));
    const landsAs = [...passedThrough.map((key) => [key, key]), ['default', 'defaultValue']];
    const differences: Array<string> = [];
    const tree = await ConfigTree.create();
    try {
        for (const [param, key] of landsAs) {
            await tree.write({ [entity.file]: entity.document({}) });
            await tree.remove(probe.file);
            const outcome = await tree.apply(ensureActionOf(descriptor), { ...probe.identity, [param]: sentinel, entity: entity.identity.name });
            if (outcome !== 'ok') {
                differences.push(`the writer on a create with an entity of "${param}" answers ${outcome}`);
            }
            if (!_.isEqual(documentOf(await tree.read(probe.file))[key], sentinel)) {
                differences.push(`the writer on a create with an entity misses "${param}", though its writer takes any param`);
            }
        }
        const created = documentOf(await tree.read(probe.file));
        if (!_.isEqual(documentOf(await tree.read(entity.file)).fields, { [String(probe.identity.name)]: created._hid })) {
            differences.push(`the writer on a create with an entity does not add the field to the entity's fields map`);
        }
    } finally {
        await tree.dispose();
    }
    return differences;
}


// ── designer saves ────────────────────────────────────────────────────

/**
 * What a save of the document has to send, by key: the document, whose `type` every writer sets itself,
 * with a `bundle` hid turned into the bundle's name, the hid next to it in `bundleHid`.
 */
function expectedParams(document: IValues): Values {
    const own = _.omit(document, 'type');
    return document.bundle === undefined ? own : { ...own, bundle: BundleService.getInstance().getBundleById(String(document.bundle)).name, bundleHid: String(document.bundle) };
}

/**
 * Whether what was sent holds what was saved: a build may add to a value (a column's `sortable`, a block's
 * `_hid`), never change or drop any of it. An empty object has to arrive empty: any other would pass against it.
 */
function holds(sent: unknown, saved: unknown): boolean {
    if (Array.isArray(saved)) {
        return Array.isArray(sent) && sent.length === saved.length && saved.every((item, index) => holds(sent[index], item));
    }
    if (_.isPlainObject(saved)) {
        return _.isPlainObject(sent) && (_.isEmpty(saved) ? _.isEmpty(sent) : Object.entries(saved as Values).every(([key, value]) => holds((sent as Values)[key], value)));
    }
    return _.isEqual(sent, saved);
}

/**
 * What one designer save sent, against the document it saves and what the descriptor says a designer may
 * send, one named in descriptorOnly only where the document holds it. A passthrough row has no rules to say
 * what may arrive: there what arrives beyond the document, but its type, must not be a key its writer keeps
 * for itself.
 */
function builderDifferences(descriptor: IConfigTypeDescriptor, probe: IKeyProbe, save: Pick<IDesignerSave, 'verb' | 'document' | 'notSent'>, params: IMigrationOperationParams): Array<string> {
    const rules = persistenceOf(descriptor).keys;
    const sent = Object.keys(params).filter((key) => params[key] !== undefined);
    const expected = expectedParams(save.document);
    const neverParams = rules.filter((rule) => rule.param === false || rule.key === SOFT_DELETE_MARKER).map((rule) => rule.key);
    const named = [...ruleKeysOf(descriptor), ...Object.keys(expected)];
    const wanted = minus(new Set([...minus(ruleKeysOf(descriptor), Object.keys(probe.descriptorOnly ?? {})), ...Object.keys(expected)]), neverParams);
    return [
        ...unnamedDifferences(minus(wanted, sent), save.notSent, (key) => `a designer ${save.verb} does not send "${key}": it would never reach the yml. Its builder has to send every key, or the document its row in KEY_PROBES saves holds no value of it yet, or still holds one of a key that is gone, or the save leaves it out on purpose and names it with its reason in notSent`),
        ...Object.entries(expected).filter(([key, value]) => wanted.includes(key) && sent.includes(key) && !holds(params[key], value)).map(([key, value]) => `a designer ${save.verb} sends "${key}" as ${JSON.stringify(params[key])}, but the document holds ${JSON.stringify(value)}: the yml would not get what was saved`),
        ...neverParams.filter((key) => sent.includes(key)).map((key) => `a designer ${save.verb} sends "${key}", which is never part of a designer save (param: false)`),
        ...(probe.passthrough
            ? minus(sent, [...named, 'type']).filter((key) => NOT_PASSED_THROUGH.includes(key)).map((key) => `a designer ${save.verb} sends "${key}", which its document does not hold and its writer does not pass through: it changes what the writer does with the save, so its builder must not add it`)
            : minus(sent, named).map((key) => `a designer ${save.verb} sends "${key}", which no key rule names`)),
    ];
}

/** Whether what reached the migration is what `toParams` returned during the save, as the row says. */
function builderKindDifferences(kind: 'toParams' | 'hand', verb: IDesignerSave['verb'], built: ReadonlyArray<unknown>, params: IMigrationOperationParams): Array<string> {
    const byToParams = built.includes(params);
    if (byToParams === (kind === 'toParams')) {
        return [];
    }
    return [`KEY_PROBES says a designer ${verb} is built by ${kind}, but what reached the migration ${byToParams ? 'is' : 'is not'} what toParams returned. A save built otherwise than its row names why in builtOtherwise`];
}

/** Runs one designer save and holds what reached the migration against it; a save that throws or sends nothing is a difference too. */
async function saveDifferences(descriptor: IConfigTypeDescriptor, probe: IKeyProbe, rowKind: 'toParams' | 'hand', save: IDesignerSave): Promise<Array<string>> {
    // TestSetup's stand-in: spying on it again hands back the very spy, typed.
    const migrate = jest.spyOn(MigrationService.getInstance(), 'createAndApplyMigration');
    const toParams = jest.spyOn(ConfigTypeRegistry.getInstance(), 'toParams');
    migrate.mockClear();
    try {
        // A copy: a service writing into what it was handed must not change what it is held to.
        const document = _.cloneDeep(save.document);
        try {
            await save.run(save.document);
        } catch (error) {
            return [`a designer ${save.verb} throws (${error instanceof Error ? error.message : String(error)}): its service no longer takes the document its row in KEY_PROBES saves, which may need a value of a new key`];
        }
        const action = ensureActionOf(descriptor);
        const operations = migrate.mock.calls.flatMap((call) => call[3]).filter((candidate) => candidate.action === action);
        if (operations.length === 0) {
            return [`a designer ${save.verb} sends no ${action}, so nothing of it reaches the yml`];
        }
        const otherKind = rowKind === 'toParams' ? 'hand' : 'toParams';
        const kind = save.builtOtherwise === undefined ? rowKind : otherKind;
        return operations.flatMap((operation) => [
            ...builderKindDifferences(kind, save.verb, toParams.mock.results.map((result) => result.value), operation.params),
            ...builderDifferences(descriptor, probe, { ...save, document }, operation.params),
        ]);
    } finally {
        toParams.mockRestore();
    }
}

const REFERENCE_FIELD_TYPES: ReadonlySet<unknown> = new Set(['reference', 'referenceMultiple']);

/** The type of the items of a `multiple` field, whose definition holds them inline or as a field's hid. */
function itemsTypeOf(items: unknown): unknown {
    if (typeof items === 'object' && items !== null && 'fieldType' in items) {
        return items.fieldType;
    }
    return FieldService.getInstance().getFieldById(String(items))?.values.fieldType;
}

/** What the reference check reads of a schema field. */
interface ISchemaField {
    values: { readonly fieldType?: unknown; readonly items?: unknown };
}

/** The `reference` rule a schema field asks for; undefined when the field holds no hid of its own. */
function referenceRuleOf(field: ISchemaField | undefined): IConfigKeyRule['reference'] {
    const fieldType: unknown = field?.values.fieldType;
    if (REFERENCE_FIELD_TYPES.has(fieldType)) {
        return true;
    }
    return fieldType === 'multiple' && REFERENCE_FIELD_TYPES.has(itemsTypeOf(field?.values.items)) ? 'each' : undefined;
}

/** A hid that is no string yet: String() of it differs from itself. */
const HID_OBJECT = { toString: (): string => 'Menu.probe' };

/**
 * What `toParams` sends for each key, against what the key's schema field asks for: a hid as its
 * string, a list of hids item by item, anything else as it is. Only a value that is no string shows
 * it, and a real save holds none: the schema's build hands a reference on as its string already.
 */
function referenceDifferences(descriptor: IConfigTypeDescriptor, probe: IKeyProbe, fields: Record<string, ISchemaField> = schemaFieldsOf(descriptor)): Array<string> {
    const rules = persistenceOf(descriptor).keys.filter((rule) => rule.param !== false);
    const values: IValues = { _hid: 'hid', name: 'probe', bundle: FIXTURE_BUNDLE_HID, label: 'Probe' };
    const expected = new Map<string, unknown>();
    for (const rule of rules) {
        const asked = referenceRuleOf(fields[rule.key]);
        values[rule.key] = asked === 'each' || rule.reference === 'each' ? [HID_OBJECT] : HID_OBJECT;
        expected.set(rule.key, asked === 'each' ? [String(HID_OBJECT)] : asked ? String(HID_OBJECT) : values[rule.key]);
    }
    const params = configParams(descriptor, values, FIXTURE_BUNDLE);
    const found = rules.map((rule) => rule.key).filter((key) => !_.isEqual(params[key], expected.get(key)));
    return unnamedDifferences(found, probe.notReference, (key) => {
        const asked = referenceRuleOf(fields[key]);
        return asked
            ? `schema field "${key}" holds ${asked === 'each' ? 'a list of hids' : 'a hid'}, but a designer save does not send ${asked === 'each' ? 'them' : 'it'} as string${asked === 'each' ? 's' : ''}: its rule needs reference: ${asked === 'each' ? "'each'" : 'true'}`
            : `the rule of "${key}" has a reference rule, but schema field "${key}" holds no hid: a designer save would turn its value into a string`;
    });
}

const SPEC_DIR = Path.dirname(fileURLToPath(import.meta.url));
const SOURCE_DIR = Path.join(SPEC_DIR, '../..');
/**
 * What names the actions but builds no designer save: the migration layer's adapters, its capture and
 * its config events, and the registry. Any other file is counted, so a builder a save calls, such as
 * buildFieldMigrationOps, is counted wherever it lives.
 */
const NOT_DESIGNER_SOURCES = [
    'system/migrations/ConfigMigrationAdapter.ts', 'system/migrations/MongoMigrationAdapter.ts', 'system/migrations/bundleToEnsureOperations.ts',
    'system/migrations/configEvents.ts', 'system/configTypes',
].map((path) => Path.join(SOURCE_DIR, path));

function sourceFiles(directory: string): Array<string> {
    return Fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = Path.join(directory, entry.name);
        if (NOT_DESIGNER_SOURCES.includes(path)) {
            return [];
        }
        if (entry.isDirectory()) {
            return sourceFiles(path);
        }
        return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
    });
}

/** A comment or a string: matching both keeps what looks like a comment inside a string. */
const COMMENT_OR_STRING = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\[\s\S])*`/g;

/** How often a source names each `ensure<Type>` action, per `<Type>`: as a literal in any quotes, however the operation around it is written, outside comments. */
function ensureSitesIn(source: string): Map<string, number> {
    const sites = new Map<string, number>();
    const code = source.replace(COMMENT_OR_STRING, (match) => (match.startsWith('/') ? '' : match));
    for (const [, type] of code.matchAll(/['"`]ensure([A-Z]\w*)['"`]/g)) {
        sites.set(type, (sites.get(type) ?? 0) + 1);
    }
    return sites;
}

/** The same over the services' source. */
const ensureSitesInSource = _.once((): Map<string, number> => ensureSitesIn(sourceFiles(SOURCE_DIR).map((file) => Fs.readFileSync(file, 'utf-8')).join('\n')));

/**
 * Whether the services' source names the type's action as often as its row in KEY_PROBES says, and the
 * row has as many saves of a place of their own, the saves naming no samePlaceAs: raising the count
 * alone does not pass a new place, it needs a save as well. Which place that save runs is not checked.
 */
function builderSourceDifferences(descriptor: IConfigTypeDescriptor, designer: DesignerBuilder, sites: ReadonlyMap<string, number> = ensureSitesInSource()): Array<string> {
    const said = designer.kind === 'none' ? 0 : designer.sites;
    const found = sites.get(descriptor.prefix) ?? 0;
    const differences = said === found ? [] : [`KEY_PROBES says ${said} place(s) of the services' source name ensure${descriptor.prefix}, the source holds ${found}: a builder needs a save in its row that runs it, and the count there`];
    if (designer.kind === 'none') {
        return differences;
    }
    const ownPlaces = designer.saves.filter((save) => save.samePlaceAs === undefined).length;
    if (ownPlaces !== designer.sites) {
        differences.push(`KEY_PROBES counts ${designer.sites} place(s) naming ensure${descriptor.prefix} but ${ownPlaces} save(s) of a place of their own: a builder needs a save that runs it, and a save running a place another save of the row runs names why in samePlaceAs`);
    }
    return differences;
}


// ── the specs ─────────────────────────────────────────────────────────

describe('config key conformance — the registry against schemas, writers, change detection and designer saves', () => {

    const test = new TestSetup();
    const registry = ConfigTypeRegistry.getInstance();
    let restoreLog: () => void = () => undefined;

    beforeAll(async () => {
        await test.beforeAll();
        const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
        restoreLog = () => spy.mockRestore();
    });

    afterAll(async () => {
        restoreLog();
        await test.afterAll();
    });


    it('every CONFIG_TYPES row has a descriptor, a migration row one of kind migration, any other row one of kind dao or none', () => {
        expect(registry.list().map((descriptor) => descriptor.type).sort()).toEqual(CONFIG_TYPES.map((row) => row.type).sort());
        for (const row of CONFIG_TYPES) {
            const kind = registry.get(row.type)?.persistence.kind;
            if (row.migration) {
                expect([row.type, kind]).toEqual([row.type, 'migration']);
            } else {
                expect([row.type, kind === 'dao' || kind === 'none']).toEqual([row.type, true]);
            }
        }
    });


    it('KEY_PROBES holds a row of exactly the migration types, RULE_QUIRKS of none other', () => {
        const types = MIGRATION_DESCRIPTORS.map((descriptor) => descriptor.type).sort();
        expect(Object.keys(KEY_PROBES).sort()).toEqual(types);
        expect(minus(Object.keys(RULE_QUIRKS), types)).toEqual([]);
    });


    it('a standalone field passes through every param but the ones pinned', () => {
        expectConforms('field', [
            ...minus(FIELD_EXCLUDE_KEYS, NOT_PASSED_THROUGH).map((key) => `FIELD_EXCLUDE_KEYS holds "${key}", which NOT_PASSED_THROUGH does not pin: a param of that name is not passed through to a field's yml`),
            ...minus(NOT_PASSED_THROUGH, FIELD_EXCLUDE_KEYS).map((key) => `NOT_PASSED_THROUGH pins "${key}", which FIELD_EXCLUDE_KEYS no longer holds: a param of that name now is passed through to a field's yml`),
        ]);
    });


    it('a field named with an entity is created with what a standalone one passes through, and lands in its fields map', async () => {
        expectConforms('field', await dockedCreateDifferences(registry.get('field') as IConfigTypeDescriptor, probeOf('field'), probeOf('entity')));
    });


    describe.each(MIGRATION_DESCRIPTORS.map((descriptor) => [descriptor.type, descriptor] as const))('%s', (type, descriptor) => {

        it('its schema fields are its descriptor keys, except the named exceptions', () => {
            const probe = probeOf(type);
            expectConforms(type, staticDifferences(descriptor, probe, schemaKeysOf(descriptor, probe)));
        });

        it('its rules keep a key from a create, a designer save or the change detection only where named, its quirks are pinned, and its hook lists its keys', () => {
            const probe = probeOf(type);
            expectConforms(type, [
                ...ruleDifferences(descriptor, probe, schemaKeysOf(descriptor, probe)),
                ...quirkDifferences(descriptor),
                ...hookKeyDifferences(descriptor, probe),
                ...exceptionDifferences(probe),
            ]);
        });

        it('its writer persists and its change detection detects what its key rules say', async () => {
            expectConforms(type, await writerDifferences(descriptor, probeOf(type)));
        });

        it('a designer save, if it has any, is built the way KEY_PROBES says and sends what it saves and every key a designer may send', async () => {
            const probe = probeOf(type);
            const { designer } = probe;
            expectConforms(type, builderSourceDifferences(descriptor, designer));
            if (designer.kind === 'none') {
                return;
            }
            if (hasToParamsSave(designer)) {
                expectConforms(type, referenceDifferences(descriptor, probe));
            }
            for (const save of designer.saves) {
                expectConforms(type, await saveDifferences(descriptor, probe, designer.kind, save));
            }
        });
    });


    it('every migration action is claimed by the config adapter, except the database scripts', async () => {
        expect(EVERY_ACTION_LISTED).toBe(true);
        const tree = await ConfigTree.create();
        try {
            const claimed = ALL_ACTIONS.filter((action) => tree.supports(action));
            expect(claimed).toEqual(ALL_ACTIONS.filter((action) => !NOT_CONFIG_ACTIONS.has(action)));
        } finally {
            await tree.dispose();
        }
    });


    it('every config type with a writer has its ensure and remove action', async () => {
        const tree = await ConfigTree.create();
        try {
            for (const { type, prefix } of MIGRATION_DESCRIPTORS) {
                expect([type, tree.supports(`ensure${prefix}` as MigrationAction), tree.supports(`remove${prefix}` as MigrationAction)]).toEqual([type, true, true]);
            }
        } finally {
            await tree.dispose();
        }
    });


    it.each(NON_MIGRATION_TYPES)('$type has no migration writer ($persistence)', async ({ type, prefix, schema }) => {
        const tree = await ConfigTree.create();
        try {
            expect(tree.supports(`ensure${prefix}` as MigrationAction)).toBe(false);
            expect(tree.supports(`remove${prefix}` as MigrationAction)).toBe(false);
        } finally {
            await tree.dispose();
        }
        expect(SchemaService.getInstance().getSchema(type as never) !== undefined).toBe(schema);
    });


    describe('the checks bite', () => {

        const descriptorOf = (type: string): IConfigTypeDescriptor => {
            const descriptor = registry.get(type);
            if (!descriptor) {
                throw new Error(`"${type}" is not registered`);
            }
            return descriptor;
        };

        /** A copy of a descriptor with other key rules, every one of them detected; the registry keeps the real one, so the writers do not change. */
        const withKeys = (descriptor: IConfigTypeDescriptor, change: (keys: ReadonlyArray<IConfigKeyRule>) => ReadonlyArray<IConfigKeyRule>): IConfigTypeDescriptor => {
            const persistence = persistenceOf(descriptor);
            return { ...descriptor, persistence: { ...persistence, keys: change(persistence.keys), changeKindKeys: undefined } };
        };

        /** The same with one rule changed. */
        const withRule = (descriptor: IConfigTypeDescriptor, key: string, change: (rule: IConfigKeyRule) => IConfigKeyRule): IConfigTypeDescriptor => withKeys(descriptor, (keys) => keys.map((rule) => (rule.key === key ? change(rule) : rule)));

        /** The first key of a real type its schema knows, its create writes and its change detection compares: the probes of a real writer name none by name. */
        const plainKeyOf = (descriptor: IConfigTypeDescriptor): string => {
            const persistence = persistenceOf(descriptor);
            const schemaKeys = schemaKeysOf(descriptor, probeOf(descriptor.type));
            const compared = persistence.changeKindKeys ?? ruleKeysOf(descriptor);
            const rule = persistence.keys.find((candidate) => candidate.key !== SOFT_DELETE_MARKER && candidate.onCreate !== 'omit' && schemaKeys.includes(candidate.key) && compared.includes(candidate.key));
            if (!rule) {
                throw new Error(`"${descriptor.type}" has no plain key`);
            }
            return rule.key;
        };

        /** The row of no real type the checks run on that need no writer, so they hold whatever the real rows hold or name. */
        const SYNTHETIC: IConfigTypeDescriptor = {
            ...MIGRATION_DESCRIPTORS[0],
            type: 'synthetic',
            prefix: 'Synthetic',
            persistence: {
                kind: 'migration', identity: ['name'], writeIdentifiers: ['_hid', 'type'], remove: 'soft', changeKind: 'keys',
                keys: [{ key: 'setting' }, { key: 'target', reference: true }, { key: 'targets', reference: 'each' }, { key: SOFT_DELETE_MARKER, onCreate: 'omit', param: false }],
            },
        };
        const SYNTHETIC_PROBE: IKeyProbe = { identity: { name: 'probe' }, create: {}, file: 'probe.yml', document: () => '', designer: { kind: 'none', why: 'it has no save' } };
        const SYNTHETIC_SCHEMA = ['_hid', 'type', 'bundle', 'name', 'label', 'setting', 'target', 'targets'];
        const SYNTHETIC_FIELDS: Record<string, ISchemaField> = {
            setting: { values: { fieldType: 'string' } },
            target: { values: { fieldType: 'reference' } },
            targets: { values: { fieldType: 'multiple', items: { fieldType: 'reference' } } },
        };
        /** What a save of the synthetic type sends and saves, the key rules' keys without the marker. */
        const SYNTHETIC_PARAMS: IMigrationOperationParams = { name: 'probe', setting: 'value', target: 'Menu.one', targets: ['Menu.one', 'Menu.two'] };

        const withoutKey = (key: string): IConfigTypeDescriptor => withKeys(SYNTHETIC, (keys) => keys.filter((rule) => rule.key !== key));
        const statically = (descriptor: IConfigTypeDescriptor, probe: IKeyProbe = SYNTHETIC_PROBE): string => ruleDifferences(descriptor, probe, SYNTHETIC_SCHEMA).join('\n');
        const builder = (params: IMigrationOperationParams, save: Partial<Pick<IDesignerSave, 'document' | 'notSent'>> = {}, descriptor: IConfigTypeDescriptor = SYNTHETIC, probe: IKeyProbe = SYNTHETIC_PROBE): Array<string> => builderDifferences(descriptor, probe, { verb: 'update', document: _.pick(SYNTHETIC_PARAMS, 'name'), ...save }, params);

        it.each(['view', 'entity'])('a key dropped from the %s descriptor fails statically and against the writer', async (type) => {
            const descriptor = descriptorOf(type);
            const key = plainKeyOf(descriptor);
            const probe = probeOf(type);
            const dropped = withKeys(descriptor, (keys) => keys.filter((rule) => rule.key !== key));
            expect(staticDifferences(dropped, probe, schemaKeysOf(dropped, probe)).join('\n')).toContain(`schema field "${key}" is no key of its descriptor`);
            const differences = (await writerDifferences(dropped, probe)).join('\n');
            expect(differences).toContain(`the writer on an update has "${key}", which no key rule says`);
            expect(differences).toContain(`the change detection has "${key}", which no key rule says`);
        });

        it('the soft-delete marker dropped from a descriptor fails statically', () => {
            expect(staticDifferences(SYNTHETIC, SYNTHETIC_PROBE, SYNTHETIC_SCHEMA)).toEqual([]);
            expect(staticDifferences(withoutKey(SOFT_DELETE_MARKER), SYNTHETIC_PROBE, SYNTHETIC_SCHEMA).join('\n')).toContain(`no key rule names "${SOFT_DELETE_MARKER}"`);
        });

        it('a field added to a schema fails statically', () => {
            expect(staticDifferences(SYNTHETIC, SYNTHETIC_PROBE, [...SYNTHETIC_SCHEMA, 'newSetting']).join('\n')).toContain('schema field "newSetting" is no key of its descriptor');
        });

        it('the field feature of a schema is no difference and no probe asks a writer for it: every writer handles the key alike', () => {
            const withFeature = [...SYNTHETIC_SCHEMA, 'feature'];
            expect(staticDifferences(SYNTHETIC, SYNTHETIC_PROBE, withFeature)).toEqual([]);
            expect(writerCandidates(SYNTHETIC, { ...SYNTHETIC_PROBE, schemaKeys: () => withFeature })).not.toContain('feature');
        });

        it('a key no writer persists fails against the writer of a hooked type', async () => {
            const stated = withKeys(descriptorOf('bundle'), (keys) => [...keys, { key: 'newSetting' }]);
            const differences = (await writerDifferences(stated, probeOf('bundle'))).join('\n');
            expect(differences).toContain('the writer on an update misses "newSetting"');
            expect(differences).toContain('the writer on a create misses "newSetting"');
            expect(differences).toContain('the change detection misses "newSetting"');
        });

        it('a key the writer of a passthrough row keeps out fails without citing a rule, passes when named, and the name goes when the key lands', () => {
            const differences = (named?: Exceptions): Array<string> => passedThroughDifferences('the writer', ['setting', 'target'], ['target'], { ...SYNTHETIC_PROBE, notPassedThrough: named });
            expect(differences().join('\n')).toContain('the writer misses "setting", though its writer takes any param');
            expect(differences().join('\n')).not.toContain('key rule');
            expect(differences({ setting: 'named' })).toEqual([]);
            expect(differences({ setting: 'named', target: 'named' }).join('\n')).toContain('"target" is named as an exception, but no such difference is left');
        });

        it('a field named with an entity that lands nothing fails', async () => {
            const entity = probeOf('entity');
            const field = probeOf('field');
            const holdingIt = { ...entity, document: (extra: Values) => entity.document({ fields: { [String(field.identity.name)]: field.identity._hid }, ...extra }) };
            expect((await dockedCreateDifferences(descriptorOf('field'), field, holdingIt)).join('\n')).toContain('the writer on a create with an entity misses "x-unknown"');
        });

        it('a create rule the writer does not keep fails against the writer', async () => {
            const descriptor = descriptorOf('menu');
            const key = plainKeyOf(descriptor);
            const stated = withRule(descriptor, key, (rule) => ({ ...rule, onCreate: 'omit' }));
            expect((await writerDifferences(stated, probeOf('menu'))).join('\n')).toContain(`the writer on a create has "${key}", which no key rule says`);
        });

        it('a writer answering a probe with an error fails, even on a key that is not to land', async () => {
            const noSuchBundle = { ...probeOf('view'), identity: { name: 'probe', bundle: 'noSuchBundle' } };
            expect((await writerDifferences(descriptorOf('view'), noSuchBundle)).join('\n')).toMatch(/the writer on a create of "x-unknown" answers error: /);
        });

        it("onCreate: 'omit' on a key other than the soft-delete marker fails unless named, and the name goes when the rule does", () => {
            const omitted = withRule(SYNTHETIC, 'setting', (rule) => ({ ...rule, onCreate: 'omit' }));
            const named = { ...SYNTHETIC_PROBE, notOnCreate: { setting: 'named' } };
            expect(statically(SYNTHETIC)).toBe('');
            expect(statically(omitted)).toContain(`the rule of "setting" says onCreate: 'omit'`);
            expect(statically(omitted, named)).toBe('');
            expect(statically(SYNTHETIC, named)).toContain('"setting" is named as an exception, but no such difference is left');
        });

        it('param: false on a key other than the soft-delete marker fails unless named, and the name goes when the rule does', () => {
            const hidden = withRule(SYNTHETIC, 'setting', (rule) => ({ ...rule, param: false }));
            const named = { ...SYNTHETIC_PROBE, notParam: { setting: 'named' } };
            expect(statically(hidden)).toContain('the rule of "setting" says param: false');
            expect(statically(hidden, named)).toBe('');
            expect(statically(SYNTHETIC, named)).toContain('"setting" is named as an exception, but no such difference is left');
            expect(builder(_.omit(SYNTHETIC_PARAMS, 'setting'), { document: _.pick(SYNTHETIC_PARAMS, 'name', 'setting') }, hidden)).toEqual([]);
        });

        it('the soft-delete marker losing param: false fails with a message of its own, not as a key the builder has to send', () => {
            const sendable = withRule(SYNTHETIC, SOFT_DELETE_MARKER, (rule) => _.omit(rule, 'param'));
            expect(statically(sendable)).toContain(`the rule of "${SOFT_DELETE_MARKER}" lost param: false`);
            expect(builder(SYNTHETIC_PARAMS, {}, sendable)).toEqual([]);
            expect(builder({ ...SYNTHETIC_PARAMS, [SOFT_DELETE_MARKER]: true }, {}, sendable).join('\n')).toContain(`sends "${SOFT_DELETE_MARKER}", which is never part of a designer save`);
        });

        it('a changeKindKeys leaving a key out fails unless named, and the name goes when the list holds it', () => {
            const narrowed: IConfigTypeDescriptor = { ...SYNTHETIC, persistence: { ...persistenceOf(SYNTHETIC), changeKindKeys: ['label', ...minus(ruleKeysOf(SYNTHETIC), ['setting'])] } };
            const named = { ...SYNTHETIC_PROBE, notDetected: { setting: 'named' } };
            expect(statically(narrowed)).toContain('changeKindKeys leaves out "setting"');
            expect(statically(narrowed, named)).toBe('');
            expect(statically(SYNTHETIC, named)).toContain('"setting" is named as an exception, but no such difference is left');
        });

        it('a changed quirk of a rule fails, a new one fails, and so does a pin of a default shape', () => {
            const marker = { [SOFT_DELETE_MARKER]: LIVE_ON_CREATE };
            expect(quirkDifferences(SYNTHETIC, marker)).toEqual([]);
            expect(quirkDifferences(withRule(SYNTHETIC, 'setting', (rule) => ({ ...rule, keepEmpty: 'falsy' })), { ...marker, setting: clearedAs('noKeys') }).join('\n')).toContain('the rule of "setting" has the shape');
            expect(quirkDifferences(SYNTHETIC, { ...marker, setting: WRITES_DEFINED }).join('\n')).toContain('the rule of "setting" has the shape {}');
            expect(quirkDifferences(withRule(SYNTHETIC, 'setting', (rule) => ({ ...rule, createDefault: () => 1 })), { ...marker, setting: { createDefault: 0 } }).join('\n')).toContain('the rule of "setting" has the shape {"createDefault":1}');
            expect(quirkDifferences(withRule(SYNTHETIC, 'setting', (rule) => ({ ...rule, onCreate: 'defined' })), marker).join('\n')).toContain('the rule of "setting" has the shape {"onCreate":"defined"}');
            expect(quirkDifferences(withRule(SYNTHETIC, SOFT_DELETE_MARKER, (rule) => _.omit(rule, 'onCreate')), marker).join('\n')).toContain(`the rule of "${SOFT_DELETE_MARKER}" has the shape {}`);
        });

        it('a reference field whose rule does not send it as a string fails, unless named', () => {
            const dropped = withRule(SYNTHETIC, 'target', (rule) => _.omit(rule, 'reference'));
            const named = { ...SYNTHETIC_PROBE, notReference: { target: 'named' } };
            expect(referenceDifferences(SYNTHETIC, SYNTHETIC_PROBE, SYNTHETIC_FIELDS)).toEqual([]);
            expect(referenceDifferences(dropped, SYNTHETIC_PROBE, SYNTHETIC_FIELDS).join('\n')).toContain('schema field "target" holds a hid, but a designer save does not send it as string: its rule needs reference: true');
            expect(referenceDifferences(dropped, named, SYNTHETIC_FIELDS)).toEqual([]);
            expect(referenceDifferences(SYNTHETIC, named, SYNTHETIC_FIELDS).join('\n')).toContain('"target" is named as an exception, but no such difference is left');
        });

        it("a list of references needs reference: 'each', and a reference rule on a field holding no hid fails", () => {
            expect(referenceDifferences(withRule(SYNTHETIC, 'targets', (rule) => _.omit(rule, 'reference')), SYNTHETIC_PROBE, SYNTHETIC_FIELDS).join('\n')).toContain("its rule needs reference: 'each'");
            expect(referenceDifferences(withRule(SYNTHETIC, 'targets', (rule) => ({ ...rule, reference: true })), SYNTHETIC_PROBE, SYNTHETIC_FIELDS).join('\n')).toContain("its rule needs reference: 'each'");
            expect(referenceDifferences(withRule(SYNTHETIC, 'setting', (rule) => ({ ...rule, reference: true })), SYNTHETIC_PROBE, SYNTHETIC_FIELDS).join('\n')).toContain('the rule of "setting" has a reference rule');
        });

        it('a key of an exported hook list no rule names fails, and so does a rule the list leaves out', () => {
            const listed = ['label', ...ruleKeysOf(SYNTHETIC)];
            expect(hookKeyDifferences(SYNTHETIC, { ...SYNTHETIC_PROBE, hookKeys: listed })).toEqual([]);
            expect(hookKeyDifferences(SYNTHETIC, { ...SYNTHETIC_PROBE, hookKeys: [...listed, 'newSetting'] }).join('\n')).toContain('holds "newSetting", which no key rule names');
            expect(hookKeyDifferences(SYNTHETIC, { ...SYNTHETIC_PROBE, hookKeys: minus(listed, ['setting']) }).join('\n')).toContain('key rule "setting" is missing');
        });

        it('a builder leaving a key out fails, a key named as not sent passes, and a builder sending it after all fails', () => {
            const without = _.omit(SYNTHETIC_PARAMS, 'setting');
            const named = { notSent: { setting: 'named' } };
            expect(builder(SYNTHETIC_PARAMS)).toEqual([]);
            expect(builder(without).join('\n')).toContain('does not send "setting"');
            expect(builder(without, named)).toEqual([]);
            expect(builder(SYNTHETIC_PARAMS, named).join('\n')).toContain('"setting" is named as an exception, but no such difference is left');
        });

        it('a builder sending what no key rule names, or a key that is never a param, fails', () => {
            expect(builder({ ...SYNTHETIC_PARAMS, [SOFT_DELETE_MARKER]: true }).join('\n')).toContain(`sends "${SOFT_DELETE_MARKER}", which is never part of a designer save`);
            expect(builder({ ...SYNTHETIC_PARAMS, newSetting: 'probe' }).join('\n')).toContain('sends "newSetting", which no key rule names');
        });

        it('a key its schema has no field of is asked of a save only where the document holds it', () => {
            const without = _.omit(SYNTHETIC_PARAMS, 'setting');
            const descriptorOnly = { ...SYNTHETIC_PROBE, descriptorOnly: { setting: 'named' } };
            expect(builder(without, {}, SYNTHETIC, descriptorOnly)).toEqual([]);
            expect(builder(without, { document: _.pick(SYNTHETIC_PARAMS, 'name', 'setting') }, SYNTHETIC, descriptorOnly).join('\n')).toContain('does not send "setting"');
            expect(builder({ ...without, setting: 'value' }, {}, SYNTHETIC, descriptorOnly)).toEqual([]);
        });

        it('a passthrough save sending beyond its document a key its writer does not pass through fails, any other key passes', () => {
            const passthrough = { ...SYNTHETIC_PROBE, passthrough: 'named' };
            const send = (extra: Values, held: Values = {}): string => builder({ ...SYNTHETIC_PARAMS, ...extra }, { document: { name: 'probe', ...held } }, SYNTHETIC, passthrough).join('\n');
            expect(send({ type: 'synthetic', newSetting: 'probe' })).toBe('');
            for (const key of minus(NOT_PASSED_THROUGH, ['type', 'name'])) {
                expect(send({ [key]: 'probe' })).toContain(`sends "${key}", which its document does not hold and its writer does not pass through`);
            }
            expect(send({ entity: 'probe' }, { entity: 'probe' })).toBe('');
        });

        it('every key of the saved document has to arrive, an identity key as well, but not its type', () => {
            const document = { _hid: 'Synthetic.one', type: 'synthetic', name: 'probe', label: 'Probe' };
            expect(builder({ ...SYNTHETIC_PARAMS, _hid: 'Synthetic.one', label: 'Probe' }, { document })).toEqual([]);
            expect(builder({ ...SYNTHETIC_PARAMS, _hid: 'Synthetic.one' }, { document }).join('\n')).toContain('does not send "label"');
            expect(builder({ ...SYNTHETIC_PARAMS, label: 'Probe' }, { document }).join('\n')).toContain('does not send "_hid"');
            expect(builder({ ...SYNTHETIC_PARAMS, _hid: 'Synthetic.one', label: 'Probe', type: 'synthetic' }, { document }).join('\n')).toContain('sends "type", which no key rule names');
        });

        it('a value that is not the saved one fails; one that only holds more passes', () => {
            const document = { name: 'probe', setting: { columns: [{ field: 'one' }, { field: 'two' }] } };
            const sentAs = (setting: unknown): Array<string> => builder({ ...SYNTHETIC_PARAMS, setting }, { document });
            expect(sentAs({ columns: [{ field: 'one', sortable: true }, { field: 'two' }], added: true })).toEqual([]);
            expect(sentAs({ columns: [{ field: 'two' }, { field: 'one' }] }).join('\n')).toContain('sends "setting" as');
            expect(sentAs({ columns: [{ field: 'one' }] }).join('\n')).toContain('the document holds');
            expect(sentAs({ columns: [{ field: 'one' }, { field: 'two' }, { field: 'three' }] }).join('\n')).toContain('sends "setting" as');
            expect(sentAs('other').join('\n')).toContain('sends "setting" as');
            const empty = { name: 'probe', setting: {} };
            expect(builder({ ...SYNTHETIC_PARAMS, setting: {} }, { document: empty })).toEqual([]);
            expect(builder({ ...SYNTHETIC_PARAMS, setting: { other: true } }, { document: empty }).join('\n')).toContain('sends "setting" as');
        });

        it('a filed document arrives under the name of its bundle, the hid next to it', () => {
            const document = { name: 'probe', bundle: SYSTEM_BUNDLE };
            const bundle = BundleService.getInstance().getBundleById(SYSTEM_BUNDLE).name;
            expect(builder({ ...SYNTHETIC_PARAMS, bundle, bundleHid: SYSTEM_BUNDLE }, { document })).toEqual([]);
            expect(builder({ ...SYNTHETIC_PARAMS, bundle: SYSTEM_BUNDLE, bundleHid: SYSTEM_BUNDLE }, { document }).join('\n')).toContain('sends "bundle" as');
            expect(builder({ ...SYNTHETIC_PARAMS, bundle }, { document }).join('\n')).toContain('does not send "bundleHid"');
            expect(builder({ ...SYNTHETIC_PARAMS, bundleHid: SYSTEM_BUNDLE }).join('\n')).toContain('sends "bundleHid", which no key rule names');
        });

        it('a save that throws or sends nothing is reported as a difference', async () => {
            const save = (run: () => Promise<unknown>): Promise<Array<string>> => saveDifferences(SYNTHETIC, SYNTHETIC_PROBE, 'hand', { verb: 'create', document: {}, run });
            expect((await save(() => Promise.reject(new Error('"badge" is required')))).join('\n')).toContain('a designer create throws ("badge" is required)');
            expect((await save(() => Promise.resolve())).join('\n')).toContain('a designer create sends no ensureSynthetic');
        });

        it('what a service writes into the document it was handed does not change what it is held to', async () => {
            const document: IValues = { name: 'probe', setting: 'value', target: 'Menu.one', targets: ['Menu.one', 'Menu.two'] };
            const differences = await saveDifferences(SYNTHETIC, SYNTHETIC_PROBE, 'hand', {
                verb: 'update',
                document,
                run: async () => {
                    document.setting = 'overwritten';
                    await MigrationService.getInstance().createAndApplyMigration('synthetic', 'spec', 'probe', [{ action: 'ensureSynthetic' as MigrationAction, params: { ...document } }]);
                },
            });
            expect(differences.join('\n')).toContain('sends "setting" as "overwritten", but the document holds "value"');
        });

        it('every operation of the action a save sends is held, not only the first', async () => {
            const document: IValues = { name: 'probe', setting: 'value', target: 'Menu.one', targets: ['Menu.one', 'Menu.two'] };
            const differences = await saveDifferences(SYNTHETIC, SYNTHETIC_PROBE, 'hand', {
                verb: 'update',
                document,
                run: () => MigrationService.getInstance().createAndApplyMigration('synthetic', 'spec', 'probe', [
                    { action: 'ensureSynthetic' as MigrationAction, params: { ...document } },
                    { action: 'ensureSynthetic' as MigrationAction, params: { ...document, setting: null } },
                ]),
            });
            expect(differences.join('\n')).toContain('sends "setting" as null, but the document holds "value"');
        });

        it('a save built otherwise than its row fails unless it says why, and saying it for one built like its row fails', async () => {
            const document: IValues = { name: 'probe', setting: 'value', target: 'Menu.one', targets: ['Menu.one', 'Menu.two'] };
            const save: IDesignerSave = {
                verb: 'update',
                document,
                run: () => MigrationService.getInstance().createAndApplyMigration('synthetic', 'spec', 'probe', [{ action: 'ensureSynthetic' as MigrationAction, params: { ...document } }]),
            };
            expect((await saveDifferences(SYNTHETIC, SYNTHETIC_PROBE, 'toParams', save)).join('\n')).toContain('KEY_PROBES says a designer update is built by toParams, but what reached the migration is not what toParams returned. A save built otherwise than its row names why in builtOtherwise');
            expect(await saveDifferences(SYNTHETIC, SYNTHETIC_PROBE, 'toParams', { ...save, builtOtherwise: 'named' })).toEqual([]);
            expect((await saveDifferences(SYNTHETIC, SYNTHETIC_PROBE, 'hand', { ...save, builtOtherwise: 'named' })).join('\n')).toContain('KEY_PROBES says a designer update is built by toParams');
        });

        it('a save that is not what toParams returned fails a toParams row, one that is fails a hand row', () => {
            const built: IMigrationOperationParams = { name: 'built' };
            expect(builderKindDifferences('toParams', 'update', [built], built)).toEqual([]);
            expect(builderKindDifferences('toParams', 'update', [built], _.omit(built, 'description')).join('\n')).toContain('is not what toParams returned');
            expect(builderKindDifferences('toParams', 'update', [], built).join('\n')).toContain('is not what toParams returned');
            expect(builderKindDifferences('hand', 'update', [], built)).toEqual([]);
            expect(builderKindDifferences('hand', 'update', [built], built).join('\n')).toContain('KEY_PROBES says a designer update is built by hand');
        });

        it('the source count finds an action in any quotes and however the operation around it is written, and not in a comment', () => {
            const sites = (source: string): number | undefined => ensureSitesIn(source).get('Menu');
            expect(sites("{ action: 'ensureMenu', params: toParams() }")).toBe(1);
            expect(sites('{ params: {}, action: "ensureMenu" }')).toBe(1);
            expect(sites('{ params: {}, action: `ensureMenu` }')).toBe(1);
            expect(sites("{ action: 'ensureMenu' as const, params }\n{ action: 'ensureMenu', params }")).toBe(2);
            expect(sites('the ensureMenu writer')).toBeUndefined();
            expect(sites("// the `ensureMenu` writer, 'ensureMenu'\n/* \"ensureMenu\"\n * `ensureMenu` */ const a = 1;")).toBeUndefined();
            expect(sites("const url = 'http://host'; const op = { action: 'ensureMenu' };")).toBe(1);
            expect(sites("const quote = \"it's\"; /* it's */ const op = { action: `ensureMenu` };")).toBe(1);
        });

        it('a place of the source no row counts, or a count the source does not show, fails', () => {
            const sites = new Map([['Synthetic', 2]]);
            const save: IDesignerSave = { verb: 'update', document: {}, run: () => Promise.resolve() };
            const hand = (count: number): DesignerBuilder => ({ kind: 'hand', sites: count, saves: Array.from({ length: count }, () => save) });
            expect(builderSourceDifferences(SYNTHETIC, hand(2), sites)).toEqual([]);
            expect(builderSourceDifferences(SYNTHETIC, hand(2), new Map()).join('\n')).toContain('the source holds 0');
            expect(builderSourceDifferences(SYNTHETIC, { kind: 'none', why: 'named' }, sites).join('\n')).toContain('the source holds 2');
            expect(builderSourceDifferences(SYNTHETIC, hand(1), sites).join('\n')).toContain('the source holds 2');
        });

        it('a raised count without a save fails, a save sharing a place counts for none, and one too many fails', () => {
            const sites = new Map([['Synthetic', 2]]);
            const save: IDesignerSave = { verb: 'update', document: {}, run: () => Promise.resolve() };
            const shared: IDesignerSave = { ...save, samePlaceAs: 'named' };
            expect(builderSourceDifferences(SYNTHETIC, { kind: 'hand', sites: 2, saves: [save] }, sites).join('\n')).toContain('counts 2 place(s) naming ensureSynthetic but 1 save(s) of a place of their own');
            expect(builderSourceDifferences(SYNTHETIC, { kind: 'hand', sites: 2, saves: [save, shared] }, sites).join('\n')).toContain('counts 2 place(s) naming ensureSynthetic but 1 save(s) of a place of their own');
            expect(builderSourceDifferences(SYNTHETIC, { kind: 'hand', sites: 2, saves: [save, shared, save] }, sites)).toEqual([]);
            expect(builderSourceDifferences(SYNTHETIC, { kind: 'hand', sites: 2, saves: [save, save, save] }, sites).join('\n')).toContain('counts 2 place(s) naming ensureSynthetic but 3 save(s) of a place of their own');
        });

        it('an exception without a difference fails', () => {
            const differences = staticDifferences(SYNTHETIC, { ...SYNTHETIC_PROBE, schemaOnly: { ghost: 'gone' } }, SYNTHETIC_SCHEMA);
            expect(differences).toEqual(['"ghost" is named as an exception, but no such difference is left: remove the exception']);
        });

        it('an empty reason fails in every table, and so does an exception its row cannot have', () => {
            const save: IDesignerSave = { verb: 'update', document: {}, run: () => Promise.resolve(), notSent: { setting: ' ' } };
            expect(exceptionDifferences(SYNTHETIC_PROBE)).toEqual([]);
            for (const table of ['schemaOnly', 'descriptorOnly', 'notOnCreate', 'notParam', 'notDetected', 'notReference', 'notPassedThrough']) {
                expect(exceptionDifferences({ ...SYNTHETIC_PROBE, [table]: { setting: '' } }).join('\n')).toContain(`${table} "setting" in KEY_PROBES names no reason`);
            }
            expect(exceptionDifferences({ ...SYNTHETIC_PROBE, passthrough: '' }).join('\n')).toContain('passthrough in KEY_PROBES names no reason');
            expect(exceptionDifferences({ ...SYNTHETIC_PROBE, designer: { kind: 'none', why: '' } }).join('\n')).toContain('why in KEY_PROBES names no reason');
            expect(exceptionDifferences({ ...SYNTHETIC_PROBE, designer: { kind: 'hand', sites: 1, saves: [{ ...save, samePlaceAs: '' }] } }).join('\n')).toContain('samePlaceAs of the update in KEY_PROBES names no reason');
            expect(exceptionDifferences({ ...SYNTHETIC_PROBE, designer: { kind: 'hand', sites: 1, saves: [save] } }).join('\n')).toContain('notSent of the update "setting" in KEY_PROBES names no reason');
            expect(exceptionDifferences({ ...SYNTHETIC_PROBE, designer: { kind: 'hand', sites: 1, saves: [{ ...save, builtOtherwise: '' }] } }).join('\n')).toContain('builtOtherwise of the update in KEY_PROBES names no reason');

            const notReference = { notReference: { setting: 'named' } };
            expect(exceptionDifferences({ ...SYNTHETIC_PROBE, ...notReference }).join('\n')).toContain('notReference names "setting", but only a toParams row');
            expect(exceptionDifferences({ ...SYNTHETIC_PROBE, ...notReference, designer: { kind: 'hand', sites: 0, saves: [] } }).join('\n')).toContain('notReference names "setting", but only a toParams row');
            expect(exceptionDifferences({ ...SYNTHETIC_PROBE, ...notReference, designer: { kind: 'toParams', sites: 0, saves: [] } })).toEqual([]);
            expect(exceptionDifferences({ ...SYNTHETIC_PROBE, ...notReference, designer: { kind: 'hand', sites: 0, saves: [{ verb: 'update', document: {}, run: () => Promise.resolve(), builtOtherwise: 'named' }] } })).toEqual([]);
            expect(exceptionDifferences({ ...SYNTHETIC_PROBE, notPassedThrough: { setting: 'named' } }).join('\n')).toContain('notPassedThrough names "setting", but only a passthrough row');
            expect(exceptionDifferences({ ...SYNTHETIC_PROBE, passthrough: 'named', notPassedThrough: { setting: 'named' } })).toEqual([]);
            expect(exceptionDifferences({ ...SYNTHETIC_PROBE, passthrough: 'named', schemaOnly: { setting: 'named' } }).join('\n')).toContain('"setting" is named between its schema and its descriptor');
        });

        it('a migration type without a row in KEY_PROBES fails loud', () => {
            expect(() => probeOf('newType')).toThrow('holds no row of it');
        });

        it('a failure names the descriptor file and the exception table', () => {
            expect(() => expectConforms('menu', ['schema field "x" is no key of its descriptor'])).toThrow(/menu\.configType\.ts[\s\S]*KEY_PROBES of configKeys\.conformance\.spec\.ts/);
            expect(() => expectConforms('field', ['the writer misses "x"'])).toThrow(/field\.configType\.ts lists no key rules[\s\S]*notPassedThrough of its row in KEY_PROBES/);
        });
    });
});
