import type { IValues } from '../../src/system/fields/BaseCollection.js';
import type { ITimeline } from '../../src/system/timelines/Timeline.js';
import type { IMenu } from '../../src/system/menu/Menu.js';
import type { IDashboard } from '../../src/system/dashboards/Dashboard.js';
import type { IPersona } from '../../src/system/personas/Persona.js';
import type { IFieldWidget } from '../../src/system/fieldWidgets/FieldWidget.js';
import type { IDisplay } from '../../src/system/displays/Display.js';
import type { IForm } from '../../src/system/forms/Form.js';
import type { ILayout } from '../../src/system/layout/Layout.js';
import type { IWorkflow } from '../../src/system/workflows/Workflow.js';

/**
 * @file The hand-written designer params builders the services had before
 * `ConfigTypeRegistry.toParams` replaced them, kept verbatim except for the removed field design
 * (`defaultFieldDesign`, gone with the herp-ui merge). These are legacyTimelineParams,
 * legacyMenuParams, legacyDashboardParams, legacyPersonaParams, legacyFieldWidgetParams,
 * legacyDisplayParams, legacyFormParams, legacyLayoutParams and legacyWorkflowParams. A few types
 * send more today. A workflow also sends `cancellable` and `priority`, which came after the builder. A timeline also
 * sends its four counts (timelineParamsWithCounts). On an update, a
 * count or a description that was cleared travels as null. A menu also sends its prefill
 * (menuParamsWithPrefill), and a persona its description (personaParamsWithDescription). Display
 * and form also carry herp-ui's host presentation defaults (field design, label placement, hiding
 * empty fields). The services' specs and configParams.spec check `toParams` against them.
 */

/**
 * TimelineConfigService's hand-written designer params builder, kept verbatim.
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

/** The four counts a timeline persists, in TimelineSchema's order. */
export const TIMELINE_COUNT_KEYS = ['pageSize', 'collapseThreshold', 'collapseVisibleBefore', 'collapseVisibleAfter'] as const;

/**
 * The designer params of a timeline: the former builder's (legacyTimelineParams) with the four
 * counts after `description`. On an update, a count or the description that `previous` held and
 * `values` no longer hold travels as null, so the writer deletes it.
 */
export function timelineParamsWithCounts(values: ITimeline, bundleName: string, previous?: IValues) {
    const { _hid, name, bundle, bundleHid, label, description, ...rest } = legacyTimelineParams(values, bundleName);
    const source: Record<string, unknown> = { ...values };
    const clearedSince = (key: string, value: unknown): unknown => (value === undefined && previous?.[key] !== undefined ? null : value);
    const counts = Object.fromEntries(TIMELINE_COUNT_KEYS.map((key) => [key, clearedSince(key, source[key])]));
    return { _hid, name, bundle, bundleHid, label, description: clearedSince('description', description), ...counts, ...rest };
}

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
        cancellable: values.cancellable,
        concurrency: values.concurrency,
        priority: values.priority,
        timeout: values.timeout,
        runAs: values.runAs?.toString(),
        nodes: values.nodes,
        edges: values.edges,
    };
}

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
        // herp-ui's host presentation defaults; an unset one stays undefined, as toParams leaves it.
        defaultLabelPlacement: values.defaultLabelPlacement,
        hideEmptyFields: values.hideEmptyFields,
        entity: values.entity?.toString(),
        layouts: values.layouts,
        actions: values.actions?.map(a => a?.toString()),
        contextSchema: values.contextSchema,
    };
}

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
        // herp-ui's host presentation defaults; an unset one stays undefined, as toParams leaves it.
        defaultLabelPlacement: values.defaultLabelPlacement,
        entity: values.entity?.toString(),
        layouts: values.layouts,
        actions: values.actions?.map(a => a?.toString()),
        actionLayout: values.actionLayout,
        contextSchema: values.contextSchema,
    };
}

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
        // Added with the sidebar rail: the layout's rail travels like its root.
        sidebarRail: values.sidebarRail,
    };
}
