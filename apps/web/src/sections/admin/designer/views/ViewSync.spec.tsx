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
