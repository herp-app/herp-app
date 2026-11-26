import type { IValues, IView } from 'herp-types';
import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { DesignerSave, useChange } from '../_shared/save/DesignerSave';
import { ViewSync } from './ViewSync';

/**
 * @file ViewSync for the list-and-detail view type: the pushed `view:update` keeps `listDetail`
 * and collapses its display, detail action and item actions to hids, so the type survives a save
 * and a populated load compares equal to the designer's hid-string state.
 * The second block pins the pushed shape for every view type (table, kanban, card list, list and
 * detail, planner) and for a view without a view type. The planner also collapses the references
 * inside its capacities and their limit block.
 */

const VIEW_HID = 'View.6130d1c90fe8d5d65f214d01';
const ENTITY_HID = 'Entity.6130d1c90fe8d5d65f214d02';
const DISPLAY_HID = 'Display.6130d1c90fe8d5d65f214d03';
const DETAIL_MENU_HID = 'Menu.6130d1c90fe8d5d65f214d04';
const ITEM_MENU_HID = 'Menu.6130d1c90fe8d5d65f214d05';

function baseView(listDetail: Record<string, unknown>, overrides: Partial<IView> = {}): IView {
    return {
        _hid: VIEW_HID,
        type: 'view',
        bundle: 'Bundle.6130d1c90fe8d5d65f214d06',
        name: 'messages',
        label: 'Messages',
        entity: { _hid: ENTITY_HID, type: 'entity', name: 'message', label: 'Message', bundle: 'Bundle.6130d1c90fe8d5d65f214d06', fields: {} },
        viewType: { listDetail },
        ...overrides,
    } as unknown as IView;
}

/** The view as the API loads it: references populated to objects. */
const populatedListDetail = {
    display: { _hid: DISPLAY_HID, type: 'display', name: 'messageItem', label: 'Message item' },
    detailAction: { _hid: DETAIL_MENU_HID, type: 'menu', name: 'openMessage', label: 'Open', action: { _hid: '' } },
    itemActions: [{ _hid: ITEM_MENU_HID, type: 'menu', name: 'archive', label: 'Archive', action: { _hid: '' } }],
    settings: { disableBulkOperations: true },
};

function Probe() {
    const change = useChange('view', VIEW_HID);
    const data = change?.kind === 'update' ? change.data as IValues : undefined;
    return <div data-testid="pushed">{data ? JSON.stringify(data) : ''}</div>;
}

function renderSync(view: IView, loadedView: IView): IValues | undefined {
    render(
        <DesignerSave dryRun>
            <ViewSync view={view} loadedView={loadedView} viewHid={VIEW_HID} />
            <Probe />
        </DesignerSave>,
    );
    const text = screen.getByTestId('pushed').textContent;
    return text ? JSON.parse(text) as IValues : undefined;
}

function pushedListDetail(data: IValues | undefined): Record<string, unknown> | undefined {
    const viewType = data?.viewType as { listDetail?: Record<string, unknown> } | undefined;
    return viewType?.listDetail;
}

describe('ViewSync — listDetail', () => {
    it('keeps listDetail and collapses display, detail action and item actions to hids', () => {
        const loaded = baseView(populatedListDetail);
        const edited = baseView(populatedListDetail, { label: 'Inbox' });

        const data = renderSync(edited, loaded);

        expect(data?.label).toBe('Inbox');
        expect(pushedListDetail(data)).toEqual({
            display: DISPLAY_HID,
            detailAction: DETAIL_MENU_HID,
            itemActions: [ITEM_MENU_HID],
            settings: { disableBulkOperations: true },
        });
    });

    it('pushes nothing when the designer holds the same references as hids', () => {
        const loaded = baseView(populatedListDetail);
        const edited = baseView({
            display: DISPLAY_HID,
            detailAction: DETAIL_MENU_HID,
            itemActions: [ITEM_MENU_HID],
            settings: { disableBulkOperations: true },
        }, { entity: ENTITY_HID as unknown as IView['entity'] });

        expect(renderSync(edited, loaded)).toBeUndefined();
    });

    it('carries no detailAction key when none is set', () => {
        const loaded = baseView({ display: DISPLAY_HID, settings: {} });
        const edited = baseView({ display: DISPLAY_HID, settings: { disableFilter: true } });

        const listDetail = pushedListDetail(renderSync(edited, loaded));

        expect(listDetail).toEqual({ display: DISPLAY_HID, settings: { disableFilter: true } });
        expect(listDetail).not.toHaveProperty('detailAction');
    });

    it('keeps a cleared detail action as an empty string', () => {
        const loaded = baseView(populatedListDetail);
        const edited = baseView({ ...populatedListDetail, detailAction: '' });

        expect(pushedListDetail(renderSync(edited, loaded))?.detailAction).toBe('');
    });

    it('pushes the freshly seeded type without a display yet', () => {
        const loaded = baseView({}, { viewType: {} });
        const edited = baseView({ settings: {} });

        const data = renderSync(edited, loaded);

        expect(data?.viewType).toEqual({ listDetail: { settings: {} } });
    });
});

const FIELD_A_HID = 'Field.6130d1c90fe8d5d65f214d11';
const FIELD_B_HID = 'Field.6130d1c90fe8d5d65f214d12';
const FORM_HID = 'Form.6130d1c90fe8d5d65f214d13';
const WIDGET_HID = 'FieldWidget.6130d1c90fe8d5d65f214d14';

type Kind = 'table' | 'kanban' | 'cardList' | 'listDetail' | 'planner';

const KINDS: Kind[] = ['table', 'kanban', 'cardList', 'listDetail', 'planner'];

function fieldOf(hid: string, name: string) {
    return { _hid: hid, type: 'field', fieldType: 'string', name, label: name };
}

function menuOf(hid: string, name: string) {
    return { _hid: hid, type: 'menu', name, label: name, action: { _hid: '' } };
}

const populatedDisplay = { _hid: DISPLAY_HID, type: 'display', name: 'messageItem', label: 'Message item' };
const populatedWidget = { _hid: WIDGET_HID, type: 'fieldWidget', name: 'subjectChip' };

/** Each view type as the API loads it. The references are objects. */
const POPULATED: Record<Kind, Record<string, unknown>> = {
    table: {
        columns: [
            { field: fieldOf(FIELD_A_HID, 'subject'), sortable: true, widget: populatedWidget },
            { field: FIELD_B_HID },
            { sortable: false },
        ],
        rowActions: [menuOf(ITEM_MENU_HID, 'archive'), DETAIL_MENU_HID, null],
        settings: { hideHeader: true },
    },
    kanban: {
        columns: fieldOf(FIELD_A_HID, 'status'),
        weight: fieldOf(FIELD_B_HID, 'statusWeight'),
        cardDisplay: populatedDisplay,
        editForm: { _hid: FORM_HID, type: 'form', name: 'messageEdit', label: 'Edit message' },
        itemActions: [menuOf(ITEM_MENU_HID, 'archive'), DETAIL_MENU_HID, null],
        settings: { disableSorting: true },
    },
    cardList: {
        display: populatedDisplay,
        columnsCount: 3,
        itemActions: [menuOf(ITEM_MENU_HID, 'archive'), DETAIL_MENU_HID, null],
        settings: { disablePagination: true },
    },
    listDetail: populatedListDetail,
    planner: {
        dateField: fieldOf(FIELD_A_HID, 'plannedDate'),
        rankField: fieldOf(FIELD_B_HID, 'planRank'),
        pinField: fieldOf(FIELD_B_HID, 'planPinned'),
        groupField: fieldOf(FIELD_A_HID, 'groupKey'),
        cardDisplay: populatedDisplay,
        editForm: { _hid: FORM_HID, type: 'form', name: 'orderEdit', label: 'Edit order' },
        itemActions: [menuOf(ITEM_MENU_HID, 'archive'), DETAIL_MENU_HID, null],
        capacities: [
            {
                key: 'people',
                label: 'People',
                sumField: fieldOf(FIELD_B_HID, 'points'),
                limit: { fromEntity: { entity: { _hid: ENTITY_HID, type: 'entity', name: 'capacityDay', fields: {} }, dateField: fieldOf(FIELD_A_HID, 'day'), valueField: fieldOf(FIELD_B_HID, 'capacityPoints'), filter: '{}' } },
            },
            { key: 'machine', label: 'Machine', sumField: FIELD_B_HID, limit: { value: 420 } },
            { key: 'free', label: 'Free', sumField: fieldOf(FIELD_B_HID, 'points') },
        ],
        range: { weeks: 6 },
        settings: { disableFilter: true },
    },
};

/** The same view types as the designer holds and saves them. The references are hids. */
const FLAT: Record<Kind, Record<string, unknown>> = {
    table: {
        // The widget of a column is not collapsed, it stays as it is.
        columns: [
            { field: FIELD_A_HID, sortable: true, widget: populatedWidget },
            { field: FIELD_B_HID },
            { sortable: false },
        ],
        rowActions: [ITEM_MENU_HID, DETAIL_MENU_HID, null],
        settings: { hideHeader: true },
    },
    kanban: {
        columns: FIELD_A_HID,
        weight: FIELD_B_HID,
        cardDisplay: DISPLAY_HID,
        editForm: FORM_HID,
        itemActions: [ITEM_MENU_HID, DETAIL_MENU_HID, null],
        settings: { disableSorting: true },
    },
    cardList: {
        display: DISPLAY_HID,
        columnsCount: 3,
        itemActions: [ITEM_MENU_HID, DETAIL_MENU_HID, null],
        settings: { disablePagination: true },
    },
    listDetail: {
        display: DISPLAY_HID,
        detailAction: DETAIL_MENU_HID,
        itemActions: [ITEM_MENU_HID],
        settings: { disableBulkOperations: true },
    },
    planner: {
        dateField: FIELD_A_HID,
        rankField: FIELD_B_HID,
        pinField: FIELD_B_HID,
        groupField: FIELD_A_HID,
        cardDisplay: DISPLAY_HID,
        editForm: FORM_HID,
        itemActions: [ITEM_MENU_HID, DETAIL_MENU_HID, null],
        capacities: [
            { key: 'people', label: 'People', sumField: FIELD_B_HID, limit: { fromEntity: { entity: ENTITY_HID, dateField: FIELD_A_HID, valueField: FIELD_B_HID, filter: '{}' } } },
            { key: 'machine', label: 'Machine', sumField: FIELD_B_HID, limit: { value: 420 } },
            { key: 'free', label: 'Free', sumField: FIELD_B_HID },
        ],
        range: { weeks: 6 },
        settings: { disableFilter: true },
    },
};

/** The shape a view type has right after its tile was chosen in the designer. */
const SEEDED: Record<Kind, Record<string, unknown>> = {
    table: { columns: [], settings: {} },
    kanban: { columns: '__tmp_field_a', weight: '__tmp_field_b' },
    cardList: { columnsCount: 4, settings: {} },
    listDetail: { settings: {} },
    planner: { settings: {} },
};

function viewWith(viewType: Record<string, unknown> | undefined, overrides: Partial<IView> = {}): IView {
    return baseView({}, { viewType: viewType as unknown as IView['viewType'], ...overrides });
}

describe('ViewSync — every view type', () => {
    it.each(KINDS)('collapses the references of %s to hids and keeps the rest', (kind) => {
        const loaded = viewWith({ [kind]: POPULATED[kind] });
        const edited = viewWith({ [kind]: POPULATED[kind] }, { label: 'Inbox' });

        const data = renderSync(edited, loaded);

        expect(data?.label).toBe('Inbox');
        expect(data?.entity).toBe(ENTITY_HID);
        expect(data?.viewType).toEqual({ [kind]: FLAT[kind] });
        expect(Object.keys(data?.viewType as Record<string, unknown>)).toEqual([kind]);
    });

    it.each(KINDS)('pushes nothing when the designer holds the %s references as hids', (kind) => {
        const loaded = viewWith({ [kind]: POPULATED[kind] });
        const edited = viewWith({ [kind]: FLAT[kind] }, { entity: ENTITY_HID as unknown as IView['entity'] });

        expect(renderSync(edited, loaded)).toBeUndefined();
    });

    it.each(KINDS)('pushes the freshly seeded %s as it is', (kind) => {
        const loaded = viewWith(undefined);
        const edited = viewWith({ [kind]: SEEDED[kind] });

        const data = renderSync(edited, loaded);

        expect(data?.viewType).toEqual({ [kind]: SEEDED[kind] });
        expect(Object.keys((data?.viewType as Record<string, Record<string, unknown>>)[kind])).toEqual(Object.keys(SEEDED[kind]));
    });

    it('pushes no viewType for a view that has none', () => {
        const loaded = viewWith(undefined);
        const edited = viewWith(undefined, { label: 'Inbox' });

        const data = renderSync(edited, loaded);

        expect(data?.label).toBe('Inbox');
        expect(data).not.toHaveProperty('viewType');
    });

    it('keeps an empty viewType empty', () => {
        const loaded = viewWith({});
        const edited = viewWith({}, { label: 'Inbox' });

        const data = renderSync(edited, loaded);

        expect(data).toHaveProperty('viewType');
        expect(data?.viewType).toEqual({});
    });

    it('drops a key in viewType that is no view type', () => {
        const loaded = viewWith({ table: FLAT.table });
        const edited = viewWith({ table: FLAT.table, notAViewType: { display: populatedDisplay } });

        const data = renderSync(edited, loaded);

        expect(data).toBeUndefined();
    });

    it('pushes only the view types when viewType holds a key that is none', () => {
        const loaded = viewWith({ cardList: FLAT.cardList });
        const edited = viewWith({ cardList: FLAT.cardList, notAViewType: { display: populatedDisplay } }, { label: 'Inbox' });

        const data = renderSync(edited, loaded);

        expect(data?.viewType).toEqual({ cardList: FLAT.cardList });
    });

    // A view should hold one view type. When it holds more, every one of them is collapsed today.
    it('collapses every view type a view holds, not only the first', () => {
        const all = { listDetail: POPULATED.listDetail, cardList: POPULATED.cardList, kanban: POPULATED.kanban, table: POPULATED.table };
        const loaded = viewWith(all);
        const edited = viewWith(all, { label: 'Inbox' });

        const data = renderSync(edited, loaded);

        expect(data?.viewType).toEqual({ table: FLAT.table, kanban: FLAT.kanban, cardList: FLAT.cardList, listDetail: FLAT.listDetail });
    });

    it('collapses entity and view actions and drops the filterSchema', () => {
        const loaded = viewWith({ table: POPULATED.table });
        const edited = viewWith({ table: POPULATED.table }, {
            label: 'Inbox',
            actions: [menuOf(ITEM_MENU_HID, 'archive'), DETAIL_MENU_HID] as unknown as IView['actions'],
            filterSchema: { type: 'object', properties: {} } as unknown as IView['filterSchema'],
        });

        const data = renderSync(edited, loaded);

        expect(data?.entity).toBe(ENTITY_HID);
        expect(data?.actions).toEqual([ITEM_MENU_HID, DETAIL_MENU_HID]);
        expect(data).not.toHaveProperty('filterSchema');
    });
});
