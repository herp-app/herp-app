import { describe, it, expect } from 'vitest';
import {
    collectRefs,
    ENDPOINTS,
    flattenRefsForWire,
    REFERENCES,
    rewriteRefs,
    type ReferenceLocation,
    type ResourceType,
} from './references';

/**
 * @file Tests for the designer save references. The view reference paths of the list-and-detail
 * type: populated display / detail action / item actions flatten to hids at the wire boundary, and
 * freshly created ones (tempHids) are rewritten to their real hids after save. It also pins the
 * endpoints DesignerSave writes to, key by key: they are read from the CONFIG_TYPES rows, and a row
 * must not move a save target unnoticed.
 * The block "view types" pins the reference paths of a view for every view type. It lists the
 * paths, and it checks what the save does with a view of each type and with a view without a type.
 * The planner also has references inside its list of capacities and inside the limit block. The
 * calendar has its time fields inside the time block, one case per kind of the block.
 */

const DISPLAY_HID = 'Display.6130d1c90fe8d5d65f214d03';
const DETAIL_MENU_HID = 'Menu.6130d1c90fe8d5d65f214d04';
const ITEM_MENU_HID = 'Menu.6130d1c90fe8d5d65f214d05';

describe('REFERENCES.view — listDetail', () => {
    it('flattens populated references to hids', () => {
        const data = {
            viewType: {
                listDetail: {
                    display: { _hid: DISPLAY_HID, name: 'messageItem' },
                    detailAction: { _hid: DETAIL_MENU_HID, name: 'openMessage' },
                    itemActions: [{ _hid: ITEM_MENU_HID, name: 'archive' }],
                    settings: { disableFilter: true },
                },
            },
        };

        expect(flattenRefsForWire('view', data)).toEqual({
            viewType: {
                listDetail: {
                    display: DISPLAY_HID,
                    detailAction: DETAIL_MENU_HID,
                    itemActions: [ITEM_MENU_HID],
                    settings: { disableFilter: true },
                },
            },
        });
    });

    it('rewrites tempHids of display, detail action and item actions', () => {
        const data = {
            viewType: {
                listDetail: {
                    display: '__tmp_display_a',
                    detailAction: '__tmp_menu_b',
                    itemActions: ['__tmp_menu_c', ITEM_MENU_HID],
                },
            },
        };
        const rewrite = new Map<string, string>([
            ['__tmp_display_a', DISPLAY_HID],
            ['__tmp_menu_b', DETAIL_MENU_HID],
            ['__tmp_menu_c', 'Menu.6130d1c90fe8d5d65f214d06'],
        ]);

        expect(rewriteRefs('view', data, rewrite)).toEqual({
            viewType: {
                listDetail: {
                    display: DISPLAY_HID,
                    detailAction: DETAIL_MENU_HID,
                    itemActions: ['Menu.6130d1c90fe8d5d65f214d06', ITEM_MENU_HID],
                },
            },
        });
    });
});

const ENTITY_HID = 'Entity.6130d1c90fe8d5d65f214d10';
const TOOLBAR_MENU_HID = 'Menu.6130d1c90fe8d5d65f214d11';
const FIELD_A_HID = 'Field__string.6130d1c90fe8d5d65f214d12';
const FIELD_B_HID = 'Field__number.6130d1c90fe8d5d65f214d13';
const WIDGET_HID = 'FieldWidget.6130d1c90fe8d5d65f214d14';
const ROW_MENU_HID = 'Menu.6130d1c90fe8d5d65f214d15';
const PIN_FIELD_HID = 'Field__boolean.6b053162b2d8f9896540e820';
const GROUP_FIELD_HID = 'Field__enumeration.6b053163c23034aeea01f329';
const SUM_FIELD_HID = 'Field__number.6b053163b74fac2be3742dc4';
const LIMIT_ENTITY_HID = 'Entity.6b053163176bac7984bd0771';
const LIMIT_DATE_HID = 'Field__date.6b0531635c52161b2932971b';
const LIMIT_VALUE_HID = 'Field__number.6b0531639a78f7c086e638d3';
const FORM_HID = 'Form.6130d1c90fe8d5d65f214d16';

// The paths every view has, with or without a view type.
const VIEW_COMMON_PATHS: ReferenceLocation[] = [
    { path: 'entity', refType: 'entity', flatten: true },
    { path: 'actions[]', refType: 'menu', flatten: true },
];

// The paths below `viewType.<key>`, per view type.
const VIEW_TYPE_PATHS: Record<string, ReferenceLocation[]> = {
    table: [
        { path: 'viewType.table.columns[].field', refType: 'field', flatten: true },
        { path: 'viewType.table.columns[].widget', refType: 'displayWidget', flatten: true },
        { path: 'viewType.table.rowActions[]', refType: 'menu', flatten: true },
    ],
    kanban: [
        { path: 'viewType.kanban.columns', refType: 'field', flatten: true },
        { path: 'viewType.kanban.weight', refType: 'field', flatten: true },
        { path: 'viewType.kanban.cardDisplay', refType: 'display', flatten: true },
        { path: 'viewType.kanban.editForm', refType: 'form', flatten: true },
        { path: 'viewType.kanban.itemActions[]', refType: 'menu', flatten: true },
    ],
    cardList: [
        { path: 'viewType.cardList.display', refType: 'display', flatten: true },
        { path: 'viewType.cardList.itemActions[]', refType: 'menu', flatten: true },
    ],
    listDetail: [
        { path: 'viewType.listDetail.display', refType: 'display', flatten: true },
        { path: 'viewType.listDetail.detailAction', refType: 'menu', flatten: true },
        { path: 'viewType.listDetail.itemActions[]', refType: 'menu', flatten: true },
    ],
    planner: [
        { path: 'viewType.planner.dateField', refType: 'field', flatten: true },
        { path: 'viewType.planner.rankField', refType: 'field', flatten: true },
        { path: 'viewType.planner.pinField', refType: 'field', flatten: true },
        { path: 'viewType.planner.groupField', refType: 'field', flatten: true },
        { path: 'viewType.planner.cardDisplay', refType: 'display', flatten: true },
        { path: 'viewType.planner.editForm', refType: 'form', flatten: true },
        { path: 'viewType.planner.itemActions[]', refType: 'menu', flatten: true },
        { path: 'viewType.planner.capacities[].sumField', refType: 'field', flatten: true },
        { path: 'viewType.planner.capacities[].limit.fromEntity.entity', refType: 'entity', flatten: true },
        { path: 'viewType.planner.capacities[].limit.fromEntity.dateField', refType: 'field', flatten: true },
        { path: 'viewType.planner.capacities[].limit.fromEntity.valueField', refType: 'field', flatten: true },
    ],
    calendar: [
        { path: 'viewType.calendar.time.range.field', refType: 'field', flatten: true },
        { path: 'viewType.calendar.time.fields.start', refType: 'field', flatten: true },
        { path: 'viewType.calendar.time.fields.end', refType: 'field', flatten: true },
        { path: 'viewType.calendar.time.fields.allDay', refType: 'field', flatten: true },
        { path: 'viewType.calendar.display', refType: 'display', flatten: true },
        { path: 'viewType.calendar.color.field', refType: 'field', flatten: true },
        { path: 'viewType.calendar.editForm', refType: 'form', flatten: true },
        { path: 'viewType.calendar.createAction', refType: 'menu', flatten: true },
        { path: 'viewType.calendar.itemActions[]', refType: 'menu', flatten: true },
    ],
};

/** Writes one reference of a test view. The three shapes below use it. */
type RefShape = (hid: string) => unknown;

// A reference loaded from the api is an object with its hid.
const populated: RefShape = (hid) => ({ _hid: hid, name: 'loaded' });
// A reference on the wire is the hid.
const flat: RefShape = (hid) => hid;
// A reference to a record of this session is a temp hid until the save.
const temp: RefShape = (hid) => `__tmp_${hid}`;

// One view per view type. Every reference a view of that type can hold is set.
const VIEW_BUILDERS: Record<string, (ref: RefShape) => Record<string, unknown>> = {
    table: (ref) => ({
        table: {
            columns: [
                { field: ref(FIELD_A_HID), sortable: true, widget: ref(WIDGET_HID) },
                { field: ref(FIELD_B_HID) },
            ],
            rowActions: [ref(ROW_MENU_HID), ref(ITEM_MENU_HID)],
            settings: { hideHeader: true },
        },
    }),
    kanban: (ref) => ({
        kanban: {
            columns: ref(FIELD_A_HID),
            weight: ref(FIELD_B_HID),
            cardDisplay: ref(DISPLAY_HID),
            editForm: ref(FORM_HID),
            itemActions: [ref(ITEM_MENU_HID)],
            settings: { disableFilter: true },
        },
    }),
    cardList: (ref) => ({
        cardList: {
            display: ref(DISPLAY_HID),
            columnsCount: 3,
            itemActions: [ref(ITEM_MENU_HID)],
            settings: { disablePagination: true },
        },
    }),
    listDetail: (ref) => ({
        listDetail: {
            display: ref(DISPLAY_HID),
            detailAction: ref(DETAIL_MENU_HID),
            itemActions: [ref(ITEM_MENU_HID)],
            settings: { disableSorting: true },
        },
    }),
    planner: (ref) => ({
        planner: {
            dateField: ref(FIELD_A_HID),
            rankField: ref(FIELD_B_HID),
            pinField: ref(PIN_FIELD_HID),
            groupField: ref(GROUP_FIELD_HID),
            cardDisplay: ref(DISPLAY_HID),
            editForm: ref(FORM_HID),
            itemActions: [ref(ITEM_MENU_HID)],
            capacities: [
                { key: 'people', label: 'People', sumField: ref(SUM_FIELD_HID), limit: { fromEntity: { entity: ref(LIMIT_ENTITY_HID), dateField: ref(LIMIT_DATE_HID), valueField: ref(LIMIT_VALUE_HID), filter: '{}' } } },
                { key: 'machine', label: 'Machine', sumField: ref(SUM_FIELD_HID), limit: { value: 420 } },
            ],
            range: { weeks: 4 },
            settings: { disableFilter: true },
        },
    }),
    // The time of a calendar is one of two kinds, so each kind is its own case.
    calendar: (ref) => ({
        calendar: {
            time: { range: { field: ref(FIELD_A_HID) } },
            display: ref(DISPLAY_HID),
            color: { field: ref(GROUP_FIELD_HID) },
            editForm: ref(FORM_HID),
            createAction: ref(DETAIL_MENU_HID),
            itemActions: [ref(ITEM_MENU_HID)],
            settings: { disableFilter: true },
        },
    }),
    'calendar with single fields': (ref) => ({
        calendar: {
            time: { fields: { start: ref(FIELD_A_HID), end: ref(FIELD_B_HID), allDay: ref(PIN_FIELD_HID), defaultDuration: 30 } },
            color: { token: 'teal' },
        },
    }),
    // A new view has no view type yet.
    'no view type': () => ({}),
};

// The hids a view of each type points to, the entity and the toolbar action included.
const VIEW_HIDS: Record<string, string[]> = {
    table: [ENTITY_HID, TOOLBAR_MENU_HID, FIELD_A_HID, WIDGET_HID, FIELD_B_HID, ROW_MENU_HID, ITEM_MENU_HID],
    kanban: [ENTITY_HID, TOOLBAR_MENU_HID, FIELD_A_HID, FIELD_B_HID, DISPLAY_HID, FORM_HID, ITEM_MENU_HID],
    cardList: [ENTITY_HID, TOOLBAR_MENU_HID, DISPLAY_HID, ITEM_MENU_HID],
    listDetail: [ENTITY_HID, TOOLBAR_MENU_HID, DISPLAY_HID, DETAIL_MENU_HID, ITEM_MENU_HID],
    planner: [
        ENTITY_HID, TOOLBAR_MENU_HID, FIELD_A_HID, FIELD_B_HID, PIN_FIELD_HID, GROUP_FIELD_HID, DISPLAY_HID, FORM_HID, ITEM_MENU_HID,
        SUM_FIELD_HID, LIMIT_ENTITY_HID, LIMIT_DATE_HID, LIMIT_VALUE_HID,
    ],
    calendar: [ENTITY_HID, TOOLBAR_MENU_HID, FIELD_A_HID, DISPLAY_HID, GROUP_FIELD_HID, FORM_HID, DETAIL_MENU_HID, ITEM_MENU_HID],
    'calendar with single fields': [ENTITY_HID, TOOLBAR_MENU_HID, FIELD_A_HID, FIELD_B_HID, PIN_FIELD_HID],
    'no view type': [ENTITY_HID, TOOLBAR_MENU_HID],
};

function viewOf(key: string, ref: RefShape): Record<string, unknown> {
    return {
        name: 'inquiries',
        label: 'Inquiries',
        entity: ref(ENTITY_HID),
        actions: [ref(TOOLBAR_MENU_HID)],
        viewType: VIEW_BUILDERS[key](ref),
    };
}

function byPath(paths: ReferenceLocation[]): ReferenceLocation[] {
    return [...paths].sort((a, b) => a.path.localeCompare(b.path));
}

function viewPaths(): ReferenceLocation[] {
    return REFERENCES.view ?? [];
}

const VIEW_CASES = Object.keys(VIEW_BUILDERS);

describe('REFERENCES.view — view types', () => {
    it.each(Object.keys(VIEW_TYPE_PATHS))('lists the reference paths of the %s view', (key) => {
        const paths = viewPaths().filter((ref) => ref.path.startsWith(`viewType.${key}.`));

        expect(byPath(paths)).toEqual(byPath(VIEW_TYPE_PATHS[key]));
    });

    it('lists the reference paths every view has', () => {
        const paths = viewPaths().filter((ref) => !ref.path.startsWith('viewType.'));

        expect(byPath(paths)).toEqual(byPath(VIEW_COMMON_PATHS));
    });

    it('has no reference path besides the common ones and those of the view types', () => {
        const all = [...VIEW_COMMON_PATHS, ...Object.values(VIEW_TYPE_PATHS).flat()];

        expect(byPath(viewPaths())).toEqual(byPath(all));
    });

    it.each(VIEW_CASES)('flattens every loaded reference to its hid: %s', (key) => {
        expect(flattenRefsForWire('view', viewOf(key, populated))).toEqual(viewOf(key, flat));
    });

    it.each(VIEW_CASES)('rewrites every temp hid to the saved hid: %s', (key) => {
        const rewrite = new Map<string, string>(VIEW_HIDS[key].map((hid) => [`__tmp_${hid}`, hid]));

        expect(rewriteRefs('view', viewOf(key, temp), rewrite)).toEqual(viewOf(key, flat));
    });

    it.each(VIEW_CASES)('collects the hid of every reference: %s', (key) => {
        const expected = [...VIEW_HIDS[key]].sort();

        expect([...collectRefs('view', viewOf(key, populated))].sort()).toEqual(expected);
        expect([...collectRefs('view', viewOf(key, flat))].sort()).toEqual(expected);
    });
});

const EXPECTED: Record<ResourceType, string> = {
    field: '/fields',
    form: '/forms',
    layout: '/layouts',
    display: '/displays',
    dashboard: '/dashboards',
    menu: '/menus',
    inputWidget: '/fieldWidgets',
    displayWidget: '/fieldWidgets',
    entity: '/entities',
    assetType: '/asset-types',
    layoutEmbedded: '/layouts/embedded',
    view: '/views',
    workflow: '/workflows',
};

describe('ENDPOINTS', () => {
    it.each(Object.entries(EXPECTED))('%s saves to %s', (type, endpoint) => {
        expect(ENDPOINTS).toHaveProperty(type, endpoint);
    });

    it('has an endpoint for exactly those resource types', () => {
        expect(Object.keys(ENDPOINTS).sort()).toEqual(Object.keys(EXPECTED).sort());
    });
});
