import { jest } from '@jest/globals';
import type { RecordReader } from './ISchema.js';
import type { IValues } from '../fields/BaseCollection.js';

/**
 * @file Tests of loading the record a write's preparation pass follows: with system context without
 * a reader; with one, as the writer reads it, and whether that read withholds something the record
 * stores (a record they may not read, a value their roles hide), said without the withheld values.
 */

const getByHerpId = jest.fn<(id: unknown) => Promise<unknown>>();

jest.unstable_mockModule('../content/ContentService.js', () => ({
    default: { getInstance: () => ({ getByHerpId }) },
}));

const { loadPreparationRecord, isWithheld } = await import('./preparationRecords.js');
const { default: NotFoundError } = await import('../systemLogMessages/NotFoundError.js');

const CLIENT_HID = 'Content__crm__client.6aeb31c5489961752ec97a4d';
const STORED: IValues = { title: 'private', code: 'PRIVCODE', address: { city: 'Ulm', zip: '89073' } };

/** A load that must answer a record the writer reads. */
async function readable(readRecord?: RecordReader) {
    const load = await loadPreparationRecord(CLIENT_HID, readRecord);
    if (!load || isWithheld(load)) {
        throw new Error(`expected a readable record, got ${JSON.stringify(load)}`);
    }
    return load;
}

describe('loadPreparationRecord', () => {
    beforeEach(() => {
        getByHerpId.mockReset();
        getByHerpId.mockResolvedValue({ values: STORED });
    });

    it('reads with system context without a reader: the stored values, nothing withheld', async () => {
        const record = await readable();

        expect(record.values).toEqual(STORED);
        expect(record.withholds(['code'])).toBe(false);
        expect(record.withholds(['address', 'zip'])).toBe(false);
    });

    it('answers a record the reader refuses as withheld, with nothing of it', async () => {
        const nobody = jest.fn<RecordReader>().mockReturnValue(undefined);

        const load = await loadPreparationRecord(CLIENT_HID, nobody);

        expect(load).toEqual({ withheld: true });
        expect(isWithheld(load)).toBe(true);
        expect(nobody).toHaveBeenCalledWith(CLIENT_HID, STORED);
    });

    it('answers what the reader reads, and by path which stored values that read withholds, never the values', async () => {
        const masked: RecordReader = (_hid, values) => ({ title: values.title, address: { city: (values.address as IValues).city } });

        const record = await readable(masked);

        expect(record.values).toEqual({ title: 'private', address: { city: 'Ulm' } });
        expect(record.withholds(['code'])).toBe(true);
        expect(record.withholds(['address', 'zip'])).toBe(true);
        expect(record.withholds(['address', 'city'])).toBe(false);
        expect(record.withholds(['title'])).toBe(false);
        // A value the record does not store is not withheld: there is nothing to read.
        expect(record.withholds(['phone'])).toBe(false);
        expect(record.withholds(['address', 'street'])).toBe(false);
        expect(JSON.stringify(record)).not.toMatch(/PRIVCODE|89073/);
    });

    it('answers no record for a hid that names no content record, and for a record that does not exist', async () => {
        const everyone: RecordReader = (_hid, values) => values;

        expect(await loadPreparationRecord('Field__string.6aeb31c5acc5600df32006c2', everyone)).toBeUndefined();
        expect(getByHerpId).not.toHaveBeenCalled();

        getByHerpId.mockRejectedValue(new NotFoundError({ message: 'no content found' }));
        expect(await loadPreparationRecord(CLIENT_HID, everyone)).toBeUndefined();

        getByHerpId.mockReset();
        getByHerpId.mockResolvedValue(undefined);
        expect(await loadPreparationRecord(CLIENT_HID, everyone)).toBeUndefined();
    });

    it('rethrows any other failure for the caller to decide', async () => {
        getByHerpId.mockRejectedValue(new Error('database unreachable'));

        await expect(loadPreparationRecord(CLIENT_HID, (_hid, values) => values)).rejects.toThrow('database unreachable');
    });
});
