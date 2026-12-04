import _ from 'lodash';
import { FIXTURE_BUNDLE, FIXTURE_BUNDLE_HID, fixtureHid } from '../../../test/configTree/configTree.js';
import {
    TIMELINE_COUNT_KEYS, legacyDashboardParams, legacyDisplayParams, legacyFieldWidgetParams, legacyFormParams, legacyLayoutParams,
    legacyMenuParams, legacyPersonaParams, legacyTimelineParams, legacyWorkflowParams, menuParamsWithPrefill, personaParamsWithDescription,
    timelineParamsWithCounts,
} from '../../../test/configTypes/legacyDesignerParams.js';
import { dashboardConfigType } from '../dashboards/dashboard.configType.js';
import { displayConfigType } from '../displays/display.configType.js';
import { fieldWidgetConfigType } from '../fieldWidgets/fieldWidget.configType.js';
import { formConfigType } from '../forms/form.configType.js';
import { layoutConfigType } from '../layout/layout.configType.js';
import { menuConfigType } from '../menu/menu.configType.js';
import { personaConfigType } from '../personas/persona.configType.js';
import { timelineConfigType } from '../timelines/timeline.configType.js';
import { workflowConfigType } from '../workflows/workflow.configType.js';
import { BUILT_IN_CONFIG_TYPES } from './builtInConfigTypes.js';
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
import { clearedValues, configParams } from './configParams.js';

/**
 * @file The designer params configParams builds equal the hand-written builders the services had
 * before `ConfigTypeRegistry.toParams` replaced them. Those builders are kept verbatim in
 * test/configTypes/legacyDesignerParams.ts. The key order must match too. Each type is checked for a
 * document holding every key, a minimal one, one holding hids as strings and ones holding cleared
 * values. A timeline also sends its four counts. On an update, a count or the description that was
 * cleared since the document held it travels as null. A menu also sends its prefill, and a persona
 * its description. Dashboards and field widgets are checked too. A display and a form map their
 * actions item by item, and a form keeps its action layout as it is. A layout keeps its region tree
 * as it is. A workflow sends its runAs as a string and keeps its graph as it is.
 * The key `feature` is pinned for every migration type: the params of a designer save hold none.
 * Not for a document that holds one, not as null for one that lost it since the last save, and a
 * cleared one is no clear to hand on. So a save can neither set nor delete the key in the yml.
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

    it('the designer params of a timeline equal TimelineConfigService\'s former builder plus the four counts, key order included', () => {
        const hid = { toString: () => fixtureHid('Timeline', 'timeline') };
        const bundleHid = { toString: () => FIXTURE_BUNDLE_HID };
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
            const expected = timelineParamsWithCounts(values as unknown as ITimeline, FIXTURE_BUNDLE);
            const actual = configParams(timelineConfigType, values as unknown as ITimeline, FIXTURE_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            // Besides the counts, the former builder's object.
            expect(Object.entries(_.omit(actual, TIMELINE_COUNT_KEYS))).toEqual(Object.entries(legacyTimelineParams(values as unknown as ITimeline, FIXTURE_BUNDLE)));
        }

        // On an update, every key the document held and lost was cleared and travels as null. A key
        // it never held stays undefined.
        const previous = { ...variants[0] } as unknown as IValues;
        const values = { _hid: hid, bundle: bundleHid, name: 'probe', label: 'Probe', collapseVisibleBefore: 0 } as unknown as ITimeline;
        const update = configParams(timelineConfigType, values, FIXTURE_BUNDLE, previous);
        expect(Object.entries(update)).toEqual(Object.entries({ ...timelineParamsWithCounts(values, FIXTURE_BUNDLE, previous), target: null, sources: null, actions: null }));
        expect(update).toMatchObject({ pageSize: null, collapseThreshold: null, collapseVisibleBefore: 0, collapseVisibleAfter: null });
        expect(update.description).toBeNull();
        expect([update.target, update.sources, update.actions]).toEqual([null, null, null]);
        const neverHeld = configParams(timelineConfigType, values, FIXTURE_BUNDLE, { ...previous, pageSize: undefined } as IValues);
        expect(Object.entries(neverHeld).filter(([key]) => key === 'pageSize')).toEqual([['pageSize', undefined]]);
    });

    it('the designer params of a menu equal MenuService\'s former builder with the prefill, key order included', () => {
        const hid = { toString: () => fixtureHid('Menu', 'menuDoc') };
        const bundleHid = { toString: () => FIXTURE_BUNDLE_HID };
        const parent = { toString: () => PARENT_MENU };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'parcels', label: 'Parcels', tabLabel: 'All parcels', icon: 'local_shipping', parent, weight: 3,
                action: { link: VIEW }, hiddenInLeftSidebar: true, tooltip: 'Every parcel', deleted: true, prefill: [{ field: 'status', source: 'open' }],
            },
            { _hid: hid, bundle: bundleHid, name: 'parcels', label: 'Parcels' },
            { _hid: fixtureHid('Menu', 'menuDoc'), bundle: FIXTURE_BUNDLE_HID, name: 'parcels', label: 'Parcels', parent: PARENT_MENU, action: { edit: fixtureHid('Form', 'formDoc') } },
            {
                _hid: hid, bundle: bundleHid, name: 'parcels', label: undefined, tabLabel: null, icon: '', parent: null, weight: 0, action: {},
                hiddenInLeftSidebar: false, tooltip: undefined, prefill: [],
            },
        ];
        for (const values of variants) {
            const expected = menuParamsWithPrefill(values as unknown as IMenu, FIXTURE_BUNDLE);
            const actual = configParams(menuConfigType, values as unknown as IValues, FIXTURE_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
            // Besides the prefill, the former builder's object.
            expect(Object.entries(_.omit(actual, 'prefill'))).toEqual(Object.entries(legacyMenuParams(values as unknown as IMenu, FIXTURE_BUNDLE)));
        }
    });

    it('the designer params of a dashboard equal DashboardService\'s former builder, key order included', () => {
        const hid = { toString: () => fixtureHid('Dashboard', 'dashboard') };
        const bundleHid = { toString: () => FIXTURE_BUNDLE_HID };
        const variants: Array<Values> = [
            { _hid: hid, bundle: bundleHid, name: 'overview', label: 'Overview', description: 'The parcels of the day', layouts: DASHBOARD_LAYOUTS, deleted: true },
            { _hid: hid, bundle: bundleHid, name: 'overview', label: 'Overview' },
            { _hid: fixtureHid('Dashboard', 'dashboard'), bundle: FIXTURE_BUNDLE_HID, name: 'overview', label: 'Overview', layouts: [] },
            { _hid: hid, bundle: bundleHid, name: 'overview', label: undefined, description: null, layouts: null },
            { _hid: hid, bundle: bundleHid, name: 'overview', label: '', description: '', layouts: undefined },
        ];
        for (const values of variants) {
            const expected = legacyDashboardParams(values as unknown as IDashboard, FIXTURE_BUNDLE);
            const actual = configParams(dashboardConfigType, values as unknown as IValues, FIXTURE_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
    });

    it('the designer params of a persona equal PersonaService\'s former builder with the description, key order included', () => {
        const hid = { toString: () => fixtureHid('Persona', 'persona') };
        const bundleHid = { toString: () => FIXTURE_BUNDLE_HID };
        const primaryMenu = { toString: () => MENU };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'shipper', label: 'Shipper', description: 'Ships parcels', icon: 'person', color: '#3366ff',
                primaryMenu, weight: 2, deleted: true,
            },
            { _hid: hid, bundle: bundleHid, name: 'shipper', label: 'Shipper' },
            { _hid: fixtureHid('Persona', 'persona'), bundle: FIXTURE_BUNDLE_HID, name: 'shipper', label: 'Shipper', primaryMenu: MENU, weight: 0 },
            { _hid: hid, bundle: bundleHid, name: 'shipper', label: undefined, description: null, icon: null, color: '', primaryMenu: null, weight: undefined },
            { _hid: hid, bundle: bundleHid, name: 'shipper', label: '', description: '' },
        ];
        for (const values of variants) {
            const expected = personaParamsWithDescription(values as unknown as IPersona, FIXTURE_BUNDLE);
            const actual = configParams(personaConfigType, values as unknown as IValues, FIXTURE_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
            // Besides the description, the former builder's object.
            expect(Object.entries(_.omit(actual, 'description'))).toEqual(Object.entries(legacyPersonaParams(values as unknown as IPersona, FIXTURE_BUNDLE)));
        }
    });

    it('the designer params of a field widget equal FieldWidgetService\'s former builder, key order included', () => {
        const hid = { toString: () => fixtureHid('FieldWidget', 'fieldWidget') };
        const bundleHid = { toString: () => FIXTURE_BUNDLE_HID };
        const widgetType = { toString: () => WIDGET_TYPE };
        const forField = { toString: () => FIELD };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'notes', label: 'Notes', description: 'Notes of a parcel', widgetType, forField,
                configuration: { minRows: 3 }, deleted: true,
            },
            { _hid: hid, bundle: bundleHid, name: 'notes', label: 'Notes' },
            { _hid: fixtureHid('FieldWidget', 'fieldWidget'), bundle: FIXTURE_BUNDLE_HID, name: 'notes', label: 'Notes', widgetType: WIDGET_TYPE, forField: FIELD, configuration: {} },
            { _hid: hid, bundle: bundleHid, name: 'notes', label: undefined, description: null, widgetType: null, forField: null, configuration: undefined },
            { _hid: hid, bundle: bundleHid, name: 'notes', label: '', description: '', widgetType, forField: undefined, configuration: null },
        ];
        for (const values of variants) {
            const expected = legacyFieldWidgetParams(values as unknown as IFieldWidget, FIXTURE_BUNDLE);
            const actual = configParams(fieldWidgetConfigType, values as unknown as IValues, FIXTURE_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
    });

    it('the designer params of a display equal DisplayService\'s former builder, its actions item by item, key order included', () => {
        const hid = { toString: () => fixtureHid('Display', 'displayDoc') };
        const bundleHid = { toString: () => FIXTURE_BUNDLE_HID };
        const entity = { toString: () => ENTITY };
        const menu = { toString: () => MENU };
        const variants: Array<Values> = [
            {
                _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', description: 'A parcel at a glance', headerTitle: '{{values.name}}',
                entity, layouts: DISPLAY_LAYOUTS, actions: [menu, PARENT_MENU], contextSchema: { customer: { fieldType: 'reference' } },
                deleted: true,
            },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel' },
            { _hid: fixtureHid('Display', 'displayDoc'), bundle: FIXTURE_BUNDLE_HID, name: 'parcel', label: 'Parcel', entity: ENTITY, layouts: [], actions: [], contextSchema: {} },
            {
                _hid: hid, bundle: bundleHid, name: 'parcel', label: undefined, description: null, headerTitle: '', entity: null,
                layouts: null, actions: null, contextSchema: null,
            },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: '', entity: undefined, actions: [menu, null, undefined], contextSchema: undefined },
        ];
        for (const values of variants) {
            const expected = legacyDisplayParams(values as unknown as IDisplay, FIXTURE_BUNDLE);
            const actual = configParams(displayConfigType, values as unknown as IValues, FIXTURE_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
        // A new list of strings, the document's own list left as it is.
        const actions = [menu, null];
        const params = configParams(displayConfigType, { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', actions } as unknown as IValues, FIXTURE_BUNDLE);
        expect(params.actions).toStrictEqual([MENU, undefined]);
        expect(actions).toStrictEqual([menu, null]);
    });

    it('the designer params of a form equal FormService\'s former builder, its actions item by item, key order included', () => {
        const hid = { toString: () => fixtureHid('Form', 'formDoc') };
        const bundleHid = { toString: () => FIXTURE_BUNDLE_HID };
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
                _hid: fixtureHid('Form', 'formDoc'), bundle: FIXTURE_BUNDLE_HID, name: 'parcel', label: 'Parcel', entity: ENTITY, layouts: [], actions: [],
                actionLayout: [], contextSchema: {},
            },
            {
                _hid: hid, bundle: bundleHid, name: 'parcel', label: undefined, description: null, headerTitle: '', entity: null, layouts: null, actions: null,
                actionLayout: null, contextSchema: null,
            },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: '', entity: undefined, actions: [menu, null, undefined], actionLayout: undefined, contextSchema: undefined },
        ];
        for (const values of variants) {
            const expected = legacyFormParams(values as unknown as IForm, FIXTURE_BUNDLE);
            const actual = configParams(formConfigType, values as unknown as IValues, FIXTURE_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
        // The action layout is handed on as it is: its menu hids are strings already, like its tokens.
        const actionLayout = ['saveBack', MENU];
        const params = configParams(formConfigType, { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', actionLayout } as unknown as IValues, FIXTURE_BUNDLE);
        expect(params.actionLayout).toBe(actionLayout);
    });

    it('the designer params of a layout equal LayoutService\'s former builder, its region tree as it is, key order included', () => {
        const hid = { toString: () => fixtureHid('Layout', 'layoutDoc') };
        const bundleHid = { toString: () => FIXTURE_BUNDLE_HID };
        const variants: Array<Values> = [
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', root: LAYOUT_ROOT, template: true, deleted: true },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel' },
            { _hid: fixtureHid('Layout', 'layoutDoc'), bundle: FIXTURE_BUNDLE_HID, name: 'parcel', label: 'Parcel', root: {} },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: undefined, root: null },
            { _hid: hid, bundle: bundleHid, name: 'parcel', label: '', root: undefined },
        ];
        for (const values of variants) {
            const expected = legacyLayoutParams(values as unknown as ILayout, FIXTURE_BUNDLE);
            const actual = configParams(layoutConfigType, values as unknown as IValues, FIXTURE_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
        const params = configParams(layoutConfigType, { _hid: hid, bundle: bundleHid, name: 'parcel', label: 'Parcel', root: LAYOUT_ROOT } as unknown as IValues, FIXTURE_BUNDLE);
        expect(params.root).toBe(LAYOUT_ROOT);
    });

    it('the designer params of a workflow equal WorkflowConfigService\'s former builder, its runAs as a string, its graph as it is, key order included', () => {
        const hid = { toString: () => fixtureHid('Workflow', 'workflow') };
        const bundleHid = { toString: () => FIXTURE_BUNDLE_HID };
        const nodes = [{ id: 'start', nodeType: 'contentEvent' }];
        const edges = [{ from: 'start', to: 'end' }];
        const full = {
            description: 'Notify on shipment', icon: 'bolt', debug: true, disabled: true, concurrency: { policy: 'drop' }, timeout: 60, runAs: { toString: () => USER }, nodes, edges,
        };
        const variants: Array<Values> = [
            { _hid: hid, bundle: bundleHid, name: 'notify', label: 'Notify', ...full, deleted: true, 'x-operator': 'kept' },
            { _hid: hid, bundle: bundleHid, name: 'notify', label: 'Notify' },
            { _hid: fixtureHid('Workflow', 'workflow'), bundle: FIXTURE_BUNDLE_HID, name: 'notify', label: 'Notify', runAs: USER, nodes: [], edges: [] },
            { _hid: hid, bundle: bundleHid, name: 'notify', label: undefined, description: '', icon: null, debug: false, disabled: false, timeout: 0, runAs: null, nodes: null, edges: undefined },
            { _hid: hid, bundle: bundleHid, name: 'notify', label: '', concurrency: {}, runAs: '', nodes, edges: [] },
        ];
        for (const values of variants) {
            const expected = legacyWorkflowParams(values as unknown as IWorkflow, FIXTURE_BUNDLE);
            const actual = configParams(workflowConfigType, values as unknown as IValues, FIXTURE_BUNDLE);
            expect(Object.entries(actual)).toEqual(Object.entries(expected));
            expect(actual).toStrictEqual(expected);
        }
        const params = configParams(workflowConfigType, { _hid: hid, bundle: bundleHid, name: 'notify', label: 'Notify', ...full } as unknown as IValues, FIXTURE_BUNDLE);
        expect(params.runAs).toBe(USER);
        expect(params.nodes).toBe(nodes);
        expect(params.edges).toBe(edges);
    });

    it('no type sends the key feature: not for a document that holds one, not as null for one that lost it, and a cleared one is no clear', () => {
        const feature = fixtureHid('Feature', 'feature');
        const types = BUILT_IN_CONFIG_TYPES.filter((descriptor) => descriptor.persistence.kind === 'migration');
        // Per type, the saves that would send the key. None may.
        const sent: Record<string, Array<string>> = {};
        for (const descriptor of types) {
            const core: IValues = { _hid: fixtureHid(descriptor.prefix, 'anyDoc'), bundle: FIXTURE_BUNDLE_HID, name: 'probe', label: 'Probe' };
            const ofFeature: IValues = { ...core, feature };
            const saves: Record<string, Values> = {
                'a create of a document that holds one': configParams(descriptor, ofFeature, FIXTURE_BUNDLE),
                'an update of a document that holds one': configParams(descriptor, ofFeature, FIXTURE_BUNDLE, ofFeature),
                'an update of a document that lost it since': configParams(descriptor, core, FIXTURE_BUNDLE, ofFeature),
                'an update of a document that holds null': configParams(descriptor, { ...core, feature: null }, FIXTURE_BUNDLE, ofFeature),
                'an update of a document that holds an empty text': configParams(descriptor, { ...core, feature: '' }, FIXTURE_BUNDLE, ofFeature),
                'an update that brings a first one': configParams(descriptor, ofFeature, FIXTURE_BUNDLE, core),
                'the clears of an input that holds null': clearedValues(descriptor, { feature: null }),
                'the clears of an input that holds an empty text': clearedValues(descriptor, { feature: '' }),
            };
            const sending = Object.keys(saves).filter((save) => 'feature' in saves[save]);
            if (sending.length) {
                sent[descriptor.type] = sending;
            }
        }
        expect(sent).toEqual({});
        // Every migration type is asked, the three that never carry the key included.
        expect(types.map((descriptor) => descriptor.type).sort()).toEqual([
            'assetType', 'bundle', 'counter', 'dashboard', 'display', 'entity', 'feature', 'field', 'fieldWidget', 'fieldWidgetType', 'form', 'layout',
            'layoutEmbedded', 'menu', 'persona', 'timeline', 'translation', 'view', 'workflow',
        ]);
    });

});
