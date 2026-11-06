import { jest } from '@jest/globals';
import type { IValues } from './BaseCollection.js';
import TestSetup from '../../../test/TestSetup.js';
import ConfigurationGenerator from '../../../test/ConfigurationGenerator.js';
import SystemLogMessageService from '../systemLogMessages/SystemLogMessageService.js';
import HerpId from '../utils/idProvider/IdProvider.js';
import FieldService from './FieldService.js';

/**
 * @file Boot with a field that does not validate: it is left out and named in the system log, and
 * so is a multiple field built from it — the boot goes on, only their entity has no content schema.
 */

describe('FieldService with a field that does not validate', () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle();
    // The shape the email app shipped first: the item of a multiple field, an asset field without
    // the asset type it has to name.
    const attachment: IValues = {
        _hid: new HerpId('Field__asset').toString(),
        type: 'field',
        fieldType: 'asset',
        bundle: bundle._hid.toString(),
        name: 'attachment',
        label: 'Attachment',
        optional: false,
    };
    const attachments: IValues = {
        _hid: new HerpId('Field__multiple').toString(),
        type: 'field',
        fieldType: 'multiple',
        bundle: bundle._hid.toString(),
        name: 'attachments',
        label: 'Attachments',
        optional: true,
        items: attachment._hid,
    };
    const entity = ConfigurationGenerator.entities.entity({ numberOfFields: 0, bundle: bundle._hid.toString() });
    (entity.fields as Record<string, unknown>).attachments = attachments._hid;
    const logSpy = jest.spyOn(SystemLogMessageService.getInstance(), 'log');
    // Taken right after the boot: the jest config clears the recorded calls before every test.
    let bootMessages: Array<string> = [];

    beforeAll(async () => {
        test.addConfiguration(bundle);
        // The multiple first, as in the app's yml: it waits for its item, which never loads.
        test.addConfiguration(attachments);
        test.addConfiguration(attachment);
        test.addConfiguration(entity as unknown as IValues);
        await test.beforeAll();
        bootMessages = logSpy.mock.calls.map(([entry]) => entry.message);
    });
    afterAll(async () => {
        logSpy.mockRestore();
        await test.afterAll();
    });

    it('boots, leaving out the field and the multiple built from it, and names both in the system log', () => {
        expect(FieldService.getInstance().getFieldById(String(attachment._hid))).toBeUndefined();
        expect(FieldService.getInstance().getFieldById(String(attachments._hid))).toBeUndefined();

        expect(bootMessages).toContainEqual(expect.stringMatching(/^The field "attachment" is not loaded: "Asset type" is required/));
        expect(bootMessages).toContainEqual('The field "attachments" is not loaded: it is built from the field "attachment", which is not loaded');
        expect(bootMessages).toContainEqual(expect.stringContaining(`The entity "${entity.name}" has no valid content schema:`));
    });
});
