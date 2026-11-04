import * as Fs from 'fs';
import * as Path from 'path';
import * as yaml from 'js-yaml';
import type { ConfigChangeKind, IMigrationOperationParams } from 'herp-types';
import type { ConfigOperationContext } from '../../src/system/migrations/configOperations/types.js';
import * as ops from '../../src/system/migrations/configOperations/index.js';
import { configChangeKind, findBundleHid } from '../../src/system/migrations/configOperations/helpers.js';
import { generateNewId } from '../../src/system/utils/idProvider/IdProvider.js';
import { consoleLog } from '../../src/system/utils/helper.js';
import { counterConfigType } from '../../src/system/counters/counter.configType.js';
import { configTypeInfo, defineConfigType, type IConfigTypeDescriptor, type IMigrationPersistence } from '../../src/system/configTypes/defineConfigType.js';
import { changeKindOf, ensureConfig, removeConfig } from '../../src/system/configTypes/configTypeOperations.js';
import type { IValues } from '../../src/system/fields/BaseCollection.js';
import { timelineConfigType } from '../../src/system/timelines/timeline.configType.js';
import type { ITimeline } from '../../src/system/timelines/Timeline.js';
import { viewConfigType } from '../../src/system/views/view.configType.js';
import { menuConfigType } from '../../src/system/menu/menu.configType.js';
import type { IMenu } from '../../src/system/menu/Menu.js';
import { layoutEmbeddedConfigType } from '../../src/system/layout/embedded/layoutEmbedded.configType.js';
import { dashboardConfigType } from '../../src/system/dashboards/dashboard.configType.js';
import type { IDashboard } from '../../src/system/dashboards/Dashboard.js';
import { personaConfigType } from '../../src/system/personas/persona.configType.js';
import type { IPersona } from '../../src/system/personas/Persona.js';
import { fieldWidgetConfigType } from '../../src/system/fieldWidgets/fieldWidget.configType.js';
import type { IFieldWidget } from '../../src/system/fieldWidgets/FieldWidget.js';
import { displayConfigType } from '../../src/system/displays/display.configType.js';
import type { IDisplay } from '../../src/system/displays/Display.js';
import { formConfigType } from '../../src/system/forms/form.configType.js';
import type { IForm } from '../../src/system/forms/Form.js';
import { layoutConfigType } from '../../src/system/layout/layout.configType.js';
import type { ILayout } from '../../src/system/layout/Layout.js';

/**
 * @file Descriptors of thirteen migration types — timeline, view, assetType, menu, workflow,
 * fieldWidgetType, layoutEmbedded, dashboard, persona, fieldWidget, display, form and layout —
 * stating today's `ensure<Type>` writers as key rules, each paired with its legacy functions in
 * `migrations/configOperations/`. The differential and replay specs run the generic operations
 * with these descriptors against the legacy functions (D5); a type with a lifecycle slot reloads
 * through its service's reload, as ConfigurationReloadService calls it (B2d). Timeline's is its
 * production descriptor, registered as a built-in type since B3a, and its legacy functions write
 * the four counts B3c added as it does;
 * Timeline as it stood before B3c (HEAD's writer, G1) is kept for the replay that shows B3c leaves
 * a tree's timelines as they are. View's, Menu's, LayoutEmbedded's, Dashboard's, Persona's,
 * FieldWidget's, Display's, Form's and Layout's are their production descriptors too, built-in types
 * like Timeline; the designer params builders of Menu, Dashboard, Persona, FieldWidget, Display,
 * Form and Layout, which the registry replaced, are kept verbatim (legacyMenuParams,
 * legacyDashboardParams, legacyPersonaParams, legacyFieldWidgetParams, legacyDisplayParams,
 * legacyFormParams, legacyLayoutParams). The other three are test-local drafts, registered nowhere:
 * a type's production descriptor arrives with its own package and replaces its draft here.
 * Counter (BQ3) never had a legacy writer: `counterReferencePair` holds its production descriptor
 * against a reference writer written by hand in the legacy writers' shape, so the differential and
 * the replay can hold it to its contract.
 */

type Operation = (ctx: ConfigOperationContext, params: IMigrationOperationParams) => Promise<void>;
type ChangeKind = (ctx: ConfigOperationContext, params: IMigrationOperationParams) => Promise<ConfigChangeKind>;

/** A descriptor and the legacy writer it must reproduce. */
export interface ILegacyPair {
    descriptor: IConfigTypeDescriptor;
    legacy: { ensure: Operation; remove: Operation; changeKind: ChangeKind };
}

/** Timeline's production descriptor (B3a): the differential and replay specs prove it, not a copy. */
export const timelineDescriptor = timelineConfigType;

/**
 * TimelineConfigService's hand-written designer params builder as it stood until B3a, verbatim:
 * `ConfigTypeRegistry.toParams('timeline', …)` replaced it and must build the same object.
 */
export function legacyTimelineParams(values: ITimeline, bundleName: string) {
    return {
        _hid: values._hid.toString(),
        name: values.name,
        bundle: bundleName,
        bundleHid: values.bundle.toString(),
        label: values.label,
        description: values.description,
        target: values.target?.toString(),
        sources: values.sources,
        actions: values.actions,
    };
}

/** The four counts of a timeline B3c persists (gap G1/S5), in TimelineSchema's order. */
export const TIMELINE_COUNT_KEYS = ['pageSize', 'collapseThreshold', 'collapseVisibleBefore', 'collapseVisibleAfter'] as const;

/**
 * The designer params of B3c: the former builder's (legacyTimelineParams) with the four counts
 * after `description`; on an update, a count `previous` held and `values` no longer hold travels as
 * null, so the writer deletes it.
 */
export function timelineParamsSinceB3c(values: ITimeline, bundleName: string, previous?: IValues) {
    const { _hid, name, bundle, bundleHid, label, description, ...rest } = legacyTimelineParams(values, bundleName);
    const source: Record<string, unknown> = { ...values };
    const counts = Object.fromEntries(TIMELINE_COUNT_KEYS.map((key) => [
        key, source[key] === undefined && previous?.[key] !== undefined ? null : source[key],
    ]));
    return { _hid, name, bundle, bundleHid, label, description, ...counts, ...rest };
}

/** Timeline as B3a and B3b registered it: without the counts, the very writer of HEAD (G1). */
const timelinePersistence = timelineConfigType.persistence as IMigrationPersistence;
export const timelineBeforeB3c = defineConfigType({
    ...timelineConfigType,
    persistence: { ...timelinePersistence, keys: timelinePersistence.keys.filter((rule) => !(TIMELINE_COUNT_KEYS as ReadonlyArray<string>).includes(rule.key)) },
});

/**
 * Timeline today (generic side) against Timeline before B3c (legacy side): a replay of a tree whose
 * timelines hold their counts, as every timeline H1 saved back does, leaves no difference.
 */
export const timelineSinceB3cPair: ILegacyPair = {
    descriptor: timelineConfigType,
    legacy: {
        ensure: (ctx, params) => ensureConfig(ctx, timelineBeforeB3c, params),
        remove: (ctx, params) => removeConfig(ctx, timelineBeforeB3c, params),
        changeKind: (ctx, params) => changeKindOf(ctx, timelineBeforeB3c, params),
    },
};

/** View's production descriptor: the differential and replay specs prove it, not a copy. */
export const viewDescriptor = viewConfigType;

export const assetTypeDescriptor = defineConfigType({
    info: configTypeInfo('assetType'),
    noun: 'asset type', nounCapitalized: 'Asset type',
    schema: async () => (await import('../../src/system/assetTypes/AssetTypeSchema.js')).default,
    runtime: async () => {
        const { default: AssetTypeService } = await import('../../src/system/assetTypes/AssetTypeService.js');
        return {
            getById: (hid: string) => AssetTypeService.getInstance().getAssetTypeById(hid),
            reload: () => AssetTypeService.getInstance().reload(),
        };
    },
    lifecycle: { slot: 'assetType' },
    persistence: {
        kind: 'migration', identity: ['name'], writeIdentifiers: ['name', 'type'],
        // An update sets allowed and deleted first, then the optional keys; a create writes every
        // defined key, `deleted` too, in ASSET_TYPE_KEYS order.
        keys: [
            { key: 'allowed', onCreate: 'defined' },
            { key: 'deleted', onCreate: 'defined', param: false },
            { key: 'description', keepEmpty: 'falsyOrNoKeys', onCreate: 'defined' },
            { key: 'fields', keepEmpty: 'falsyOrNoKeys', onCreate: 'defined' },
            { key: 'viewer', keepEmpty: 'falsyOrNoKeys', onCreate: 'defined' },
            { key: 'previewService', keepEmpty: 'falsyOrNoKeys', onCreate: 'defined' },
            { key: 'constraints', keepEmpty: 'falsyOrNoKeys', onCreate: 'defined' },
            { key: 'versioning', keepEmpty: 'falsyOrNoKeys', onCreate: 'defined' },
        ],
        createOrder: ['description', 'allowed', 'fields', 'viewer', 'previewService', 'constraints', 'versioning', 'deleted'],
        remove: 'soft', changeKind: 'keys',
    },
});

/** Menu's production descriptor: the differential and replay specs prove it, not a copy. */
export const menuDescriptor = menuConfigType;

/**
 * MenuService's hand-written designer params builder of a create and an update (the same object for
 * both), verbatim: `ConfigTypeRegistry.toParams('menu', …)` replaced it and must build the same object.
 */
export function legacyMenuParams(values: IMenu, bundleName: string) {
    return {
        _hid: values._hid.toString(),
        name: values.name,
        bundle: bundleName,
        bundleHid: values.bundle.toString(),
        label: values.label,
        tabLabel: values.tabLabel,
        icon: values.icon,
        parent: values.parent?.toString(),
        weight: values.weight,
        action: values.action,
        hiddenInLeftSidebar: values.hiddenInLeftSidebar,
        tooltip: values.tooltip,
    };
}

export const workflowDescriptor = defineConfigType({
    info: configTypeInfo('workflow'),
    noun: 'workflow', nounCapitalized: 'Workflow',
    schema: async () => (await import('../../src/system/workflows/WorkflowSchema.js')).default,
    runtime: async () => {
        const { default: WorkflowConfigService } = await import('../../src/system/workflows/WorkflowConfigService.js');
        return {
            getById: (hid: string) => WorkflowConfigService.getInstance().getWorkflowById(hid),
            reload: () => WorkflowConfigService.getInstance().reload(),
        };
    },
    lifecycle: { slot: 'workflow' },
    persistence: {
        kind: 'migration', identity: ['name'], writeIdentifiers: ['name', 'type'],
        keys: [
            ...['description', 'icon', 'debug', 'disabled', 'concurrency', 'timeout'].map((key) => ({ key, keepEmpty: 'workflowEmpty', onCreate: 'workflowEmpty' } as const)),
            { key: 'runAs', keepEmpty: 'workflowEmpty', onCreate: 'workflowEmpty', reference: true },
            { key: 'nodes', keepEmpty: 'workflowEmpty', onCreate: 'workflowEmpty' },
            { key: 'edges', keepEmpty: 'workflowEmpty', onCreate: 'workflowEmpty' },
            { key: 'deleted', onCreate: 'omit', param: false },
        ],
        remove: 'soft', changeKind: 'clearAware',
    },
});

export const fieldWidgetTypeDescriptor = defineConfigType({
    info: configTypeInfo('fieldWidgetType'),
    noun: 'fieldWidgetType', nounCapitalized: 'FieldWidgetType',
    schema: async () => (await import('../../src/system/fieldWidgets/FieldWidgetTypeSchema.js')).default,
    runtime: async () => {
        const { default: FieldWidgetTypeService } = await import('../../src/system/fieldWidgets/FieldWidgetTypeService.js');
        return {
            getById: (hid: string) => FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(hid),
            reload: () => FieldWidgetTypeService.getInstance().reload(),
        };
    },
    lifecycle: { slot: 'fieldWidgetType' },
    persistence: {
        kind: 'migration', identity: ['name'], writeIdentifiers: ['name', 'type'],
        keys: [
            'description', 'widgetType', 'forFieldsOf', 'configurationSchema', 'exampleConfiguration', 'multiple', 'systemOnly', 'source', 'frame',
        ].map((key) => ({ key, keepEmpty: 'nullOrEmptyString', onCreate: 'nullOrEmptyString' } as const)),
        remove: 'unlink', changeKind: 'keys',
    },
});

/** LayoutEmbedded's production descriptor: the differential and replay specs prove it, not a copy. */
export const layoutEmbeddedDescriptor = layoutEmbeddedConfigType;

/** Dashboard's production descriptor: the differential and replay specs prove it, not a copy. */
export const dashboardDescriptor = dashboardConfigType;

/**
 * DashboardService's hand-written designer params builder of a create and an update (the same
 * object for both), verbatim: `ConfigTypeRegistry.toParams('dashboard', …)` replaced it and must
 * build the same object.
 */
export function legacyDashboardParams(values: IDashboard, bundleName: string) {
    return {
        _hid: values._hid.toString(),
        name: values.name,
        bundle: bundleName,
        bundleHid: values.bundle.toString(),
        label: values.label,
        description: values.description,
        layouts: values.layouts,
    };
}

/** Persona's production descriptor: the differential and replay specs prove it, not a copy. */
export const personaDescriptor = personaConfigType;

/**
 * PersonaService's hand-written designer params builder of a create and an update (the same object
 * for both), verbatim: `ConfigTypeRegistry.toParams('persona', …)` replaced it and must build the
 * same object.
 */
export function legacyPersonaParams(values: IPersona, bundleName: string) {
    return {
        _hid: values._hid.toString(),
        name: values.name,
        bundle: bundleName,
        bundleHid: values.bundle.toString(),
        label: values.label,
        icon: values.icon,
        color: values.color,
        primaryMenu: values.primaryMenu?.toString(),
        weight: values.weight,
    };
}

/** FieldWidget's production descriptor: the differential and replay specs prove it, not a copy. */
export const fieldWidgetDescriptor = fieldWidgetConfigType;

/**
 * FieldWidgetService's hand-written designer params builder of a create and an update (the same
 * object for both), verbatim: `ConfigTypeRegistry.toParams('fieldWidget', …)` replaced it and must
 * build the same object.
 */
export function legacyFieldWidgetParams(values: IFieldWidget, bundleName: string) {
    return {
        _hid: values._hid.toString(),
        name: values.name,
        bundle: bundleName,
        bundleHid: values.bundle.toString(),
        label: values.label,
        description: values.description,
        widgetType: values.widgetType?.toString(),
        forField: values.forField?.toString(),
        configuration: values.configuration,
    };
}

/** Display's production descriptor: the differential and replay specs prove it, not a copy. */
export const displayDescriptor = displayConfigType;

/**
 * DisplayService's hand-written designer params builder of a create and an update (the same object
 * for both), verbatim: `ConfigTypeRegistry.toParams('display', …)` replaced it and must build the
 * same object — `actions` mapped item by item, as the `reference: 'each'` rule sends it.
 */
export function legacyDisplayParams(values: IDisplay, bundleName: string) {
    return {
        _hid: values._hid.toString(),
        name: values.name,
        bundle: bundleName,
        bundleHid: values.bundle.toString(),
        label: values.label,
        description: values.description,
        headerTitle: values.headerTitle,
        defaultFieldDesign: values.defaultFieldDesign,
        entity: values.entity?.toString(),
        layouts: values.layouts,
        actions: values.actions?.map(a => a?.toString()),
        contextSchema: values.contextSchema,
    };
}

/** Form's production descriptor: the differential and replay specs prove it, not a copy. */
export const formDescriptor = formConfigType;

/**
 * FormService's hand-written designer params builder of a create and an update (the same object
 * for both), verbatim: `ConfigTypeRegistry.toParams('form', …)` replaced it and must build the same
 * object — `actions` mapped item by item, as the `reference: 'each'` rule sends it, `actionLayout`
 * as it is.
 */
export function legacyFormParams(values: IForm, bundleName: string) {
    return {
        _hid: values._hid.toString(),
        name: values.name,
        bundle: bundleName,
        bundleHid: values.bundle.toString(),
        label: values.label,
        description: values.description,
        headerTitle: values.headerTitle,
        entity: values.entity?.toString(),
        layouts: values.layouts,
        actions: values.actions?.map(a => a?.toString()),
        actionLayout: values.actionLayout,
        contextSchema: values.contextSchema,
    };
}

/** Layout's production descriptor: the differential and replay specs prove it, not a copy. */
export const layoutDescriptor = layoutConfigType;

/**
 * LayoutService's hand-written designer params builder of a create and an update (the same object
 * for both), verbatim: `ConfigTypeRegistry.toParams('layout', …)` replaced it and must build the
 * same object.
 */
export function legacyLayoutParams(values: ILayout, bundleName: string) {
    return {
        _hid: values._hid.toString(),
        name: values.name,
        bundle: bundleName,
        bundleHid: values.bundle.toString(),
        label: values.label,
        root: values.root,
    };
}

export const LEGACY_PAIRS: ReadonlyArray<ILegacyPair> = [
    { descriptor: timelineDescriptor, legacy: { ensure: ops.ensureTimeline, remove: ops.removeTimeline, changeKind: ops.timelineChangeKind } },
    { descriptor: viewDescriptor, legacy: { ensure: ops.ensureView, remove: ops.removeView, changeKind: ops.viewChangeKind } },
    { descriptor: assetTypeDescriptor, legacy: { ensure: ops.ensureAssetType, remove: ops.removeAssetType, changeKind: ops.assetTypeChangeKind } },
    { descriptor: menuDescriptor, legacy: { ensure: ops.ensureMenu, remove: ops.removeMenu, changeKind: ops.menuChangeKind } },
    { descriptor: workflowDescriptor, legacy: { ensure: ops.ensureWorkflow, remove: ops.removeWorkflow, changeKind: ops.workflowChangeKind } },
    { descriptor: fieldWidgetTypeDescriptor, legacy: { ensure: ops.ensureFieldWidgetType, remove: ops.removeFieldWidgetType, changeKind: ops.fieldWidgetTypeChangeKind } },
    { descriptor: layoutEmbeddedDescriptor, legacy: { ensure: ops.ensureLayoutEmbedded, remove: ops.removeLayoutEmbedded, changeKind: ops.layoutEmbeddedChangeKind } },
    { descriptor: dashboardDescriptor, legacy: { ensure: ops.ensureDashboard, remove: ops.removeDashboard, changeKind: ops.dashboardChangeKind } },
    { descriptor: personaDescriptor, legacy: { ensure: ops.ensurePersona, remove: ops.removePersona, changeKind: ops.personaChangeKind } },
    { descriptor: fieldWidgetDescriptor, legacy: { ensure: ops.ensureFieldWidget, remove: ops.removeFieldWidget, changeKind: ops.fieldWidgetChangeKind } },
    { descriptor: displayDescriptor, legacy: { ensure: ops.ensureDisplay, remove: ops.removeDisplay, changeKind: ops.displayChangeKind } },
    { descriptor: formDescriptor, legacy: { ensure: ops.ensureForm, remove: ops.removeForm, changeKind: ops.formChangeKind } },
    { descriptor: layoutDescriptor, legacy: { ensure: ops.ensureLayout, remove: ops.removeLayout, changeKind: ops.layoutChangeKind } },
];


/** The settings of a counter (BQ3): written unless cleared (null or ""), deleted from the yml when cleared on an update. */
const COUNTER_SETTINGS = ['period', 'start', 'kind'];

function isClearedSetting(value: unknown): boolean {
    return value === null || value === '';
}

/**
 * The counter contract written by hand in ensureTimeline's shape: the reference the built-in
 * descriptor's generic writer is held to, since no legacy ensureCounter ever existed.
 */
async function ensureCounterReference(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(ctx.configurationsPath, { type: 'counter', name, bundle: bundleHid });
    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (label !== undefined) {
            data.label = label;
        }
        for (const key of COUNTER_SETTINGS) {
            if (params[key] !== undefined && isClearedSetting(params[key])) {
                delete data[key];
            } else if (params[key] !== undefined) {
                data[key] = params[key];
            }
        }
        if (params.deleted !== undefined) {
            data.deleted = params.deleted;
        }
        await ctx.fileAdapter.writeFile(data, existing.path, existing.filename, existing.fileFormat, ['name', 'type']);
        consoleLog(`Updated counter "${name}"`);
        return;
    }

    const counterData: Record<string, unknown> = {
        _hid: (params._hid as string) || generateNewId('Counter').toString(),
        type: 'counter',
        bundle: bundleHid,
        name: name as string,
        label: (label || name) as string,
    };
    for (const key of COUNTER_SETTINGS) {
        if (params[key] !== undefined && !isClearedSetting(params[key])) {
            counterData[key] = params[key];
        }
    }
    const dirPath = Path.join(ctx.configurationsPath, bundle as string, 'counters');
    await Fs.promises.mkdir(dirPath, { recursive: true });
    await Fs.promises.writeFile(Path.join(dirPath, `${name}.counter.yml`), yaml.dump(counterData));
    consoleLog(`Created counter "${name}" in bundle "${bundle}"`);
}

async function removeCounterReference(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);
    const counterFile = await ctx.fileAdapter.findFile(ctx.configurationsPath, { type: 'counter', name, bundle: bundleHid });
    if (!counterFile) {
        throw new Error(`Counter "${name}" not found`);
    }
    const data = counterFile.data as Record<string, unknown>;
    data.deleted = true;
    await ctx.fileAdapter.writeFile(data, counterFile.path, counterFile.filename, counterFile.fileFormat, ['name', 'type']);
    consoleLog(`Deleted counter "${name}"`);
}

/** The built-in counter descriptor against the hand-written reference of its contract (BQ3). */
export const counterReferencePair: ILegacyPair = {
    descriptor: counterConfigType,
    legacy: {
        ensure: ensureCounterReference,
        remove: removeCounterReference,
        changeKind: (ctx, params) => configChangeKind(ctx, 'counter', params, ['label', ...COUNTER_SETTINGS, 'deleted']),
    },
};
