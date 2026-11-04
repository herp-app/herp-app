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
import { assetTypeConfigType } from '../../src/system/assetTypes/assetType.configType.js';
import { fieldWidgetTypeConfigType } from '../../src/system/fieldWidgets/fieldWidgetType.configType.js';
import { workflowConfigType } from '../../src/system/workflows/workflow.configType.js';
import type { IWorkflow } from '../../src/system/workflows/Workflow.js';

/**
 * @file The production descriptors of thirteen migration types — timeline, view, assetType, menu,
 * workflow, fieldWidgetType, layoutEmbedded, dashboard, persona, fieldWidget, display, form and
 * layout — under the names the specs import them by, and the hand-written designer params builders
 * `ConfigTypeRegistry.toParams` replaced, kept verbatim: legacyTimelineParams, legacyMenuParams,
 * legacyDashboardParams, legacyPersonaParams, legacyFieldWidgetParams, legacyDisplayParams,
 * legacyFormParams, legacyLayoutParams and legacyWorkflowParams. A timeline sends its four counts
 * besides (timelineParamsSinceB3c), a menu its prefill (menuParamsWithPrefill) and a persona its
 * description (personaParamsWithDescription). The services' specs and configParams.spec hold
 * `toParams` to them.
 */

/** Timeline's production descriptor. */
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

/** View's production descriptor. */
export const viewDescriptor = viewConfigType;

/** AssetType's production descriptor. */
export const assetTypeDescriptor = assetTypeConfigType;

/** Menu's production descriptor. */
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

/** The designer params of a menu since its descriptor holds the prefill: the former builder's (legacyMenuParams), the prefill last. */
export function menuParamsWithPrefill(values: IMenu, bundleName: string) {
    return { ...legacyMenuParams(values, bundleName), prefill: values.prefill };
}

/** Workflow's production descriptor. */
export const workflowDescriptor = workflowConfigType;

/**
 * WorkflowConfigService's hand-written designer params builder of a create and an update (the same
 * object for both), verbatim: `ConfigTypeRegistry.toParams('workflow', …)` replaced it and must build
 * the same object.
 */
export function legacyWorkflowParams(values: IWorkflow, bundleName: string) {
    return {
        _hid: values._hid.toString(),
        name: values.name,
        bundle: bundleName,
        bundleHid: values.bundle.toString(),
        label: values.label,
        description: values.description,
        icon: values.icon,
        debug: values.debug,
        disabled: values.disabled,
        concurrency: values.concurrency,
        timeout: values.timeout,
        runAs: values.runAs?.toString(),
        nodes: values.nodes,
        edges: values.edges,
    };
}

/** FieldWidgetType's production descriptor. */
export const fieldWidgetTypeDescriptor = fieldWidgetTypeConfigType;

/** LayoutEmbedded's production descriptor. */
export const layoutEmbeddedDescriptor = layoutEmbeddedConfigType;

/** Dashboard's production descriptor. */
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

/** Persona's production descriptor. */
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

/** The designer params of a persona since its descriptor holds the description: the former builder's (legacyPersonaParams), the description right after the label. */
export function personaParamsWithDescription(values: IPersona, bundleName: string) {
    const { _hid, name, bundle, bundleHid, label, ...rest } = legacyPersonaParams(values, bundleName);
    return { _hid, name, bundle, bundleHid, label, description: values.description, ...rest };
}

/** FieldWidget's production descriptor. */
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

/** Display's production descriptor. */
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

/** Form's production descriptor. */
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

/** Layout's production descriptor. */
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
