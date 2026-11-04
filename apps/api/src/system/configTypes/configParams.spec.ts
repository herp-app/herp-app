import _ from 'lodash';
import { SAFETY_BUNDLE, SAFETY_BUNDLE_HID, fixtureHid } from '../../../test/configSafetyNet/configTree.js';
import {
    TIMELINE_COUNT_KEYS, dashboardDescriptor, displayDescriptor, fieldWidgetDescriptor, formDescriptor, layoutDescriptor, legacyDashboardParams,
    legacyDisplayParams, legacyFieldWidgetParams, legacyFormParams, legacyLayoutParams, legacyMenuParams, legacyPersonaParams, legacyTimelineParams,
    legacyWorkflowParams, menuDescriptor, menuParamsWithPrefill, personaDescriptor, personaParamsWithDescription, timelineDescriptor,
    timelineParamsSinceB3c, workflowDescriptor,
} from '../../../test/configTypes/legacyDescriptors.js';
import type { IDashboard } from '../dashboards/Dashboard.js';
import type { IDisplay } from '../displays/Display.js';
import type { IValues } from '../fields/BaseCollection.js';
import type { IFieldWidget } from '../fieldWidgets/FieldWidget.js';
import type { IForm } from '../forms/Form.js';
import type { ILayout } from '../layout/Layout.js';
import type { IMenu } from '../menu/Menu.js';
import type { IPersona } from '../personas/Persona.js';
import type { ITimeline } from '../timelines/Timeline.js';
import type { IWorkflow } from '../workflows/Workflow.js';
import { configParams } from './configParams.js';

/**
 * @file The designer params configParams builds equal the hand-written builders the services had
 * before `ConfigTypeRegistry.toParams` replaced them, kept verbatim in test/configTypes/legacyDescriptors.ts,
 * key order included, for a document holding every key, a minimal one, one holding hids as strings and
 * ones holding cleared values: a timeline's with its four counts (a count or the description cleared
 * since the document held it travels as null on an update), a menu's with its prefill, a dashboard's, a persona's with its
 * description, a field widget's, a display's and a form's with their actions mapped item by item (a
 * form's action layout as it is), a layout's with its region tree as it is and a workflow's with its
 * runAs as a string and its graph as it is.
 */

type Values = Record<string, unknown>;

const ENTITY = fixtureHid('Entity', 'entity');
const FIELD = fixtureHid('Field__string', 'field');
const WIDGET_TYPE = fixtureHid('FieldWidgetType', 'fieldWidgetType');
const MENU = fixtureHid('Menu', 'menu');
const PARENT_MENU = fixtureHid('Menu', 'parentMenu');
const VIEW = fixtureHid('View', 'view');
const USER = fixtureHid('Content__system__users', 'user');
const LAYOUT = fixtureHid('Layout', 'layout');
/** The layouts of a dashboard: a layout with a view placed into one of its slots. */
const DASHBOARD_LAYOUTS = [{ layout: LAYOUT, slots: [{ slotId: 'main', element: { view: { viewReference: VIEW } } }] }];
/** The layouts of a display: a layout with a field placed into one of its slots. */
const DISPLAY_LAYOUTS = [{ layout: LAYOUT, slots: [{ slotId: 'main', element: { field: { fieldReference: FIELD } } }] }];
/** The layouts of a form: a layout with a field placed into one of its slots. */
const FORM_LAYOUTS = [{ layout: LAYOUT, slots: [{ slotId: 'main', element: { field: { fieldReference: FIELD } } }] }];
/** The header actions of a form in their order: the built-in save buttons around a menu. */
const ACTION_LAYOUT = ['save', MENU, 'saveBack'];
/** The region tree of a layout: a stack holding a heading and a slot. */
const LAYOUT_ROOT = { id: 'root', layout: 'stack', elements: [{ heading: { id: 'title', props: { text: 'Parcel', level: 1 } } }, { slot: { id: 'main' } }] };


describe('the designer params of the registry equal the services\' former builders', () => {

    it('the designer params of a timeline equal TimelineConfigService\'s former builder with the counts of B3c, key order included', () => {
        const hid = { toString: () => fixtureHid('Timeline', 'timeline') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const target = { toString: () => ENTITY };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'probe', label: 'Probe', description: 'Feed', target, sources: { versions: true }, actions: [MENU], deleted: true,
                pageSize: 20, collapseThreshold: 4, collapseVisibleBefore: 0, collapseVisibleAfter: 1,
            },
            { _hid: hid, bundle: bundleHid, name: 'probe', label: 'Probe' },
            { _hid: hid, bundle: bundleHid, name: 'probe', label: undefined, description: null, target: null, sources: undefined, actions: [], pageSize: null, collapseThreshold: '' },
        ];
        for (const values of variants) {
            const expected = timelineParamsSinceB3c(values as unknown as ITimeline, SAFETY_BUNDLE);
            const actual = configParams(timelineDescriptor, values as unknown as ITimeline, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            // Besides the counts, the former builder's object.
            expect(Object.entries(_.omit(actual, TIMELINE_COUNT_KEYS))).toEqual(Object.entries(legacyTimelineParams(values as unknown as ITimeline, SAFETY_BUNDLE)));
        }

        // An update: every key the document held and lost was cleared and travels as null (the counts
        // and the description since B3c, every key since 2026-11-04); one it never held stays undefined.
        const previous = { ...variants[0] } as unknown as IValues;
        const values = { _hid: hid, bundle: bundleHid, name: 'probe', label: 'Probe', collapseVisibleBefore: 0 } as unknown as ITimeline;
        const update = configParams(timelineDescriptor, values, SAFETY_BUNDLE, previous);
        expect(Object.entries(update)).toEqual(Object.entries({ ...timelineParamsSinceB3c(values, SAFETY_BUNDLE, previous), target: null, sources: null, actions: null }));
        expect(update).toMatchObject({ pageSize: null, collapseThreshold: null, collapseVisibleBefore: 0, collapseVisibleAfter: null });
        expect(update.description).toBeNull();
        expect([update.target, update.sources, update.actions]).toEqual([null, null, null]);
        const neverHeld = configParams(timelineDescriptor, values, SAFETY_BUNDLE, { ...previous, pageSize: undefined } as IValues);
        expect(Object.entries(neverHeld).filter(([key]) => key === 'pageSize')).toEqual([['pageSize', undefined]]);
    });

    it('the designer params of a menu equal MenuService\'s former builder with the prefill, key order included', () => {
        const hid = { toString: () => fixtureHid('Menu', 'menuDoc') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const parent = { toString: () => PARENT_MENU };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'parcels', label: 'Parcels', tabLabel: 'All parcels', icon: 'local_shipping', parent, weight: 3,
                action: { link: VIEW }, hiddenInLeftSidebar: true, tooltip: 'Every parcel', deleted: true, prefill: [{ field: 'status', source: 'open' }],
            },
            { _hid: hid, bundle: bundleHid, name: 'parcels', label: 'Parcels' },
            { _hid: fixtureHid('Menu', 'menuDoc'), bundle: SAFETY_BUNDLE_HID, name: 'parcels', label: 'Parcels', parent: PARENT_MENU, action: { edit: fixtureHid('Form', 'formDoc') } },
            {
                _hid: hid, bundle: bundleHid, name: 'parcels', label: undefined, tabLabel: null, icon: '', parent: null, weight: 0, action: {},
                hiddenInLeftSidebar: false, tooltip: undefined, prefill: [],
            },
        ];
        for (const values of variants) {
            const expected = menuParamsWithPrefill(values as unknown as IMenu, SAFETY_BUNDLE);
            const actual = configParams(menuDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
            // Besides the prefill, the former builder's object.
            expect(Object.entries(_.omit(actual, 'prefill'))).toEqual(Object.entries(legacyMenuParams(values as unknown as IMenu, SAFETY_BUNDLE)));
        }
    });

    it('the designer params of a dashboard equal DashboardService\'s former builder, key order included', () => {
        const hid = { toString: () => fixtureHid('Dashboard', 'dashboard') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const variants: Array<Values> = [
            { _hid: hid, bundle: bundleHid, name: 'overview', label: 'Overview', description: 'The parcels of the day', layouts: DASHBOARD_LAYOUTS, deleted: true },
            { _hid: hid, bundle: bundleHid, name: 'overview', label: 'Overview' },
            { _hid: fixtureHid('Dashboard', 'dashboard'), bundle: SAFETY_BUNDLE_HID, name: 'overview', label: 'Overview', layouts: [] },
            { _hid: hid, bundle: bundleHid, name: 'overview', label: undefined, description: null, layouts: null },
            { _hid: hid, bundle: bundleHid, name: 'overview', label: '', description: '', layouts: undefined },
        ];
        for (const values of variants) {
            const expected = legacyDashboardParams(values as unknown as IDashboard, SAFETY_BUNDLE);
            const actual = configParams(dashboardDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
    });

    it('the designer params of a persona equal PersonaService\'s former builder with the description, key order included', () => {
        const hid = { toString: () => fixtureHid('Persona', 'persona') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const primaryMenu = { toString: () => MENU };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'shipper', label: 'Shipper', description: 'Ships parcels', icon: 'person', color: '#3366ff',
                primaryMenu, weight: 2, deleted: true,
            },
            { _hid: hid, bundle: bundleHid, name: 'shipper', label: 'Shipper' },
            { _hid: fixtureHid('Persona', 'persona'), bundle: SAFETY_BUNDLE_HID, name: 'shipper', label: 'Shipper', primaryMenu: MENU, weight: 0 },
            { _hid: hid, bundle: bundleHid, name: 'shipper', label: undefined, description: null, icon: null, color: '', primaryMenu: null, weight: undefined },
            { _hid: hid, bundle: bundleHid, name: 'shipper', label: '', description: '' },
        ];
        for (const values of variants) {
            const expected = personaParamsWithDescription(values as unknown as IPersona, SAFETY_BUNDLE);
            const actual = configParams(personaDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
            // Besides the description, the former builder's object.
            expect(Object.entries(_.omit(actual, 'description'))).toEqual(Object.entries(legacyPersonaParams(values as unknown as IPersona, SAFETY_BUNDLE)));
        }
    });

    it('the designer params of a field widget equal FieldWidgetService\'s former builder, key order included', () => {
        const hid = { toString: () => fixtureHid('FieldWidget', 'fieldWidget') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const widgetType = { toString: () => WIDGET_TYPE };
        const forField = { toString: () => FIELD };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'notes', label: 'Notes', description: 'Notes of a parcel', widgetType, forField,
                configuration: { minRows: 3 }, deleted: true,
            },
            { _hid: hid, bundle: bundleHid, name: 'notes', label: 'Notes' },
            { _hid: fixtureHid('FieldWidget', 'fieldWidget'), bundle: SAFETY_BUNDLE_HID, name: 'notes', label: 'Notes', widgetType: WIDGET_TYPE, forField: FIELD, configuration: {} },
            { _hid: hid, bundle: bundleHid, name: 'notes', label: undefined, description: null, widgetType: null, forField: null, configuration: undefined },
            { _hid: hid, bundle: bundleHid, name: 'notes', label: '', description: '', widgetType, forField: undefined, configuration: null },
        ];
        for (const values of variants) {
            const expected = legacyFieldWidgetParams(values as unknown as IFieldWidget, SAFETY_BUNDLE);
            const actual = configParams(fieldWidgetDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
    });

    it('the designer params of a display equal DisplayService\'s former builder, its actions item by item, key order included', () => {
        const hid = { toString: () => fixtureHid('Display', 'displayDoc') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const entity = { toString: () => ENTITY };
        const menu = { toString: () => MENU };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', description: 'A parcel at a glance', headerTitle: '{{values.name}}',
                defaultFieldDesign: 'box', entity, layouts: DISPLAY_LAYOUTS, actions: [menu, PARENT_MENU], contextSchema: { customer: { fieldType: 'reference' } },
                deleted: true,
            },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel' },
            { _hid: fixtureHid('Display', 'displayDoc'), bundle: SAFETY_BUNDLE_HID, name: 'parcel', label: 'Parcel', entity: ENTITY, layouts: [], actions: [], contextSchema: {} },
            {
                _hid: hid, bundle: bundleHid, name: 'parcel', label: undefined, description: null, headerTitle: '', defaultFieldDesign: null, entity: null,
                layouts: null, actions: null, contextSchema: null,
            },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: '', defaultFieldDesign: undefined, entity: undefined, actions: [menu, null, undefined], contextSchema: undefined },
        ];
        for (const values of variants) {
            const expected = legacyDisplayParams(values as unknown as IDisplay, SAFETY_BUNDLE);
            const actual = configParams(displayDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
        // A new list of strings, the document's own list left as it is.
        const actions = [menu, null];
        const params = configParams(displayDescriptor, { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', actions } as unknown as IValues, SAFETY_BUNDLE);
        expect(params.actions).toStrictEqual([MENU, undefined]);
        expect(actions).toStrictEqual([menu, null]);
    });

    it('the designer params of a form equal FormService\'s former builder, its actions item by item, key order included', () => {
        const hid = { toString: () => fixtureHid('Form', 'formDoc') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const entity = { toString: () => ENTITY };
        const menu = { toString: () => MENU };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', description: 'Edit a parcel', headerTitle: '{{values.name}}', entity,
                layouts: FORM_LAYOUTS, actions: [menu, PARENT_MENU], actionLayout: ACTION_LAYOUT, contextSchema: { duplicate: { fieldType: 'boolean' } },
                deleted: true,
            },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel' },
            {
                _hid: fixtureHid('Form', 'formDoc'), bundle: SAFETY_BUNDLE_HID, name: 'parcel', label: 'Parcel', entity: ENTITY, layouts: [], actions: [],
                actionLayout: [], contextSchema: {},
            },
            {
                _hid: hid, bundle: bundleHid, name: 'parcel', label: undefined, description: null, headerTitle: '', entity: null, layouts: null, actions: null,
                actionLayout: null, contextSchema: null,
            },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: '', entity: undefined, actions: [menu, null, undefined], actionLayout: undefined, contextSchema: undefined },
        ];
        for (const values of variants) {
            const expected = legacyFormParams(values as unknown as IForm, SAFETY_BUNDLE);
            const actual = configParams(formDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
        // The action layout is handed on as it is: its menu hids are strings already, like its tokens.
        const actionLayout = ['saveBack', MENU];
        const params = configParams(formDescriptor, { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', actionLayout } as unknown as IValues, SAFETY_BUNDLE);
        expect(params.actionLayout).toBe(actionLayout);
    });

    it('the designer params of a layout equal LayoutService\'s former builder, its region tree as it is, key order included', () => {
        const hid = { toString: () => fixtureHid('Layout', 'layoutDoc') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const variants: Array<Values> = [
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', root: LAYOUT_ROOT, template: true, deleted: true },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel' },
            { _hid: fixtureHid('Layout', 'layoutDoc'), bundle: SAFETY_BUNDLE_HID, name: 'parcel', label: 'Parcel', root: {} },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: undefined, root: null },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: '', root: undefined },
        ];
        for (const values of variants) {
            const expected = legacyLayoutParams(values as unknown as ILayout, SAFETY_BUNDLE);
            const actual = configParams(layoutDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
        const params = configParams(layoutDescriptor, { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', root: LAYOUT_ROOT } as unknown as IValues, SAFETY_BUNDLE);
        expect(params.root).toBe(LAYOUT_ROOT);
    });

    it('the designer params of a workflow equal WorkflowConfigService\'s former builder, its runAs as a string, its graph as it is, key order included', () => {
        const hid = { toString: () => fixtureHid('Workflow', 'workflow') };
        const bundleHid = { toString: () => SAFETY_BUNDLE_HID };
        const nodes = [{ id: 'start', nodeType: 'contentEvent' }];
        const edges = [{ from: 'start', to: 'end' }];
        const full = {
            description: 'Notify on shipment', icon: 'bolt', debug: true, disabled: true, concurrency: { policy: 'drop' }, timeout: 60, runAs: { toString: () => USER }, nodes, edges,
        };
        const variants: Array<Values> = [
            { _hid: hid, bundle: bundleHid, name: 'notify', label: 'Notify', ...full, deleted: true, 'x-operator': 'kept' },
            { _hid: hid, bundle: bundleHid, name: 'notify', label: 'Notify' },
            { _hid: fixtureHid('Workflow', 'workflow'), bundle: SAFETY_BUNDLE_HID, name: 'notify', label: 'Notify', runAs: USER, nodes: [], edges: [] },
            { _hid: hid, bundle: bundleHid, name: 'notify', label: undefined, description: '', icon: null, debug: false, disabled: false, timeout: 0, runAs: null, nodes: null, edges: undefined },
            { _hid: hid, bundle: bundleHid, name: 'notify', label: '', concurrency: {}, runAs: '', nodes, edges: [] },
        ];
        for (const values of variants) {
            const expected = legacyWorkflowParams(values as unknown as IWorkflow, SAFETY_BUNDLE);
            const actual = configParams(workflowDescriptor, values as unknown as IValues, SAFETY_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
        const params = configParams(workflowDescriptor, { _hid: hid, bundle: bundleHid, name: 'notify', label: 'Notify', ...full } as unknown as IValues, SAFETY_BUNDLE);
        expect(params.runAs).toBe(USER);
        expect(params.nodes).toBe(nodes);
        expect(params.edges).toBe(edges);
    });

});
