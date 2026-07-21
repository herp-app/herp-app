import type { IMigration } from 'herp-types';
import { isConfigOnlyMigration } from './migrationClassification.js';

function mig(...actions: Array<string>): IMigration {
    return {
        _mid: 'Migration.b.1',
        source: 's',
        sequence: 1,
        bundle: 'b',
        label: 'l',
        operations: actions.map((action) => ({ action, params: {} })),
    } as IMigration;
}

describe('isConfigOnlyMigration', () => {

    it('is true when every operation is an ensure* op', () => {
        expect(isConfigOnlyMigration(mig('ensureBundle', 'ensureEntity', 'ensureField', 'ensureFieldInEntity'))).toBe(true);
    });

    it('is false when any operation is mutative / data-bearing', () => {
        expect(isConfigOnlyMigration(mig('ensureField', 'removeField'))).toBe(false);
        expect(isConfigOnlyMigration(mig('changeFieldType'))).toBe(false);
        expect(isConfigOnlyMigration(mig('setDefault'))).toBe(false);
        expect(isConfigOnlyMigration(mig('renameField'))).toBe(false);
        expect(isConfigOnlyMigration(mig('createEntity'))).toBe(false);
        expect(isConfigOnlyMigration(mig('addField'))).toBe(false);
        expect(isConfigOnlyMigration(mig('script'))).toBe(false);
        expect(isConfigOnlyMigration(mig('databaseScript'))).toBe(false);
    });

    it('treats an empty operation list as squashable', () => {
        expect(isConfigOnlyMigration(mig())).toBe(true);
    });
});
