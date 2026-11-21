import { jest } from '@jest/globals';
import { hidPattern } from 'herp-types';
import { ITEM_HID_TYPE } from 'herp-types/utils';
import TestSetup from '../../../test/TestSetup.js';
import ConfigurationGenerator from '../../../test/ConfigurationGenerator.js';
import layoutSystemConfiguration from './LayoutSystemConfigurations.js';
import contentSystemConfiguration from '../content/ContentSystemConfigurations.js';
import userSystemConfiguration from '../user/UserSystemConfigurations.js';
import SystemConfigurationService from '../configurations/SystemConfigurationService.js';
import FieldService from '../fields/FieldService.js';
import LayoutService from './LayoutService.js';
import FormSchema from '../forms/FormSchema.js';

/**
 * @file Specs of the stable ids of slot placements. Every placement of a form, display or
 * dashboard (`layouts[].slots[]`) carries an `_hid` (`Item.<24 hex>`): a placement that comes
 * without one gets one, one that has one keeps it, and an update pairs a placement with its
 * previous state by that id instead of by its position, so a reordered placement keeps its own
 * widget override.
 */

type Slot = Record<string, unknown>;

describe('slot placements carry stable ids', () => {
    const test = new TestSetup();
    let layoutHid: string;
    let emailHid: string;
    let languageHid: string;

    const slot = (field: string, extra: Slot = {}): Slot => ({ slotId: 'main', element: { field: { fieldReference: field } }, ...extra });

    const build = (slots: Array<Slot>, previous?: Array<Slot>): Array<Slot> => {
        const base = ConfigurationGenerator.forms.user();
        const before = previous ? new FormSchema().build({ ...base, layouts: [{ layout: layoutHid, slots: previous }] } as never).values : undefined;
        const form = new FormSchema().build({ ...base, layouts: [{ layout: layoutHid, slots }] } as never, before as never);
        return (form.values.layouts as unknown as Array<{ slots: Array<Slot> }>)[0].slots;
    };

    beforeAll(async () => {
        test.disableSystemConfigurations();
        contentSystemConfiguration();
        layoutSystemConfiguration();
        userSystemConfiguration();
        await test.beforeAll();
        await FieldService.getInstance().init();
        jest.spyOn(SystemConfigurationService.getInstance(), 'getConfigurationsByType').mockReturnValue([]);
        await LayoutService.getInstance().init();
        const system = SystemConfigurationService.getInstance();
        layoutHid = String(system.getHid('layout', 'system', 'one_column'));
        emailHid = String(system.getHid('field', 'system', 'userEmail'));
        languageHid = String(system.getHid('field', 'system', 'userLanguage'));
    });

    afterAll(async () => {
        await test.afterAll();
    });


    it('gives a placement without an id one, and each its own', () => {
        const slots = build([slot(emailHid), slot(languageHid)]);

        expect(String(slots[0]._hid)).toMatch(hidPattern(ITEM_HID_TYPE));
        expect(String(slots[1]._hid)).toMatch(hidPattern(ITEM_HID_TYPE));
        expect(slots[0]._hid).not.toBe(slots[1]._hid);
    });

    it('keeps the id a placement comes with', () => {
        const slots = build([slot(emailHid, { _hid: 'Item.aaaaaaaaaaaaaaaaaaaaaaaa' })]);

        expect(slots[0]._hid).toBe('Item.aaaaaaaaaaaaaaaaaaaaaaaa');
    });

    it('pairs a reordered placement with its own previous state, not with the one at its position', () => {
        const email = slot(emailHid, { _hid: 'Item.aaaaaaaaaaaaaaaaaaaaaaaa', labelPlacement: 'left' });
        const language = slot(languageHid, { _hid: 'Item.bbbbbbbbbbbbbbbbbbbbbbbb' });
        // The update swaps the two and sends no label placement at all.
        const slots = build(
            [slot(languageHid, { _hid: 'Item.bbbbbbbbbbbbbbbbbbbbbbbb' }), slot(emailHid, { _hid: 'Item.aaaaaaaaaaaaaaaaaaaaaaaa' })],
            [email, language],
        );

        expect(slots.map((entry) => entry._hid)).toEqual(['Item.bbbbbbbbbbbbbbbbbbbbbbbb', 'Item.aaaaaaaaaaaaaaaaaaaaaaaa']);
        // By position the language placement would have inherited the email's label placement.
        expect(slots[0].labelPlacement).toBeUndefined();
        expect(slots[1].labelPlacement).toBe('left');
    });
});
