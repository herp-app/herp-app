import { describe, it, expect } from 'vitest';
import { flattenRefsForWire, rewriteRefs } from './references';

/**
 * @file The view reference paths of the list-and-detail type: populated display / detail action /
 * item actions flatten to hids at the wire boundary, and freshly created ones (tempHids) are
 * rewritten to their real hids after save.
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
