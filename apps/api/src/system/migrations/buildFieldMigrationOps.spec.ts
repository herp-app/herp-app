import type { IFieldMigrationDecision } from 'herp-types';
import { buildFieldMigrationOps } from './buildFieldMigrationOps.js';

const ctx = { bundleName: 'shop', bundleHid: 'Bundle.shop00000000000000000000' };

describe('buildFieldMigrationOps', () => {

    it('rename move → renameField without a strategy (Mongo $rename)', () => {
        const d: IFieldMigrationDecision = { kind: 'rename', entity: 'e', field: 'f', from: 'a', to: 'b', strategy: 'move' };
        expect(buildFieldMigrationOps(d, ctx)).toEqual([
            { action: 'renameField', params: { entity: 'e', bundle: 'shop', from: 'a', to: 'b' } },
        ]);
    });

    it('rename drop → renameField strategy:drop', () => {
        const d: IFieldMigrationDecision = { kind: 'rename', entity: 'e', field: 'f', from: 'a', to: 'b', strategy: 'drop' };
        expect(buildFieldMigrationOps(d, ctx)).toEqual([
            { action: 'renameField', params: { entity: 'e', bundle: 'shop', from: 'a', to: 'b', strategy: 'drop' } },
        ]);
    });

    it('changeType convert → changeFieldType with transform', () => {
        const d: IFieldMigrationDecision = { kind: 'changeType', entity: 'e', field: 'price', fromType: 'string', toType: 'number', convert: 'toNumber' };
        expect(buildFieldMigrationOps(d, ctx)).toEqual([
            { action: 'changeFieldType', params: { entity: 'e', bundle: 'shop', name: 'price', from: 'string', to: 'number', transform: 'toNumber' } },
        ]);
    });

    it('changeType keep → changeFieldType without transform (config only)', () => {
        const d: IFieldMigrationDecision = { kind: 'changeType', entity: 'e', field: 'price', fromType: 'string', toType: 'number', convert: 'keep' };
        expect(buildFieldMigrationOps(d, ctx)).toEqual([
            { action: 'changeFieldType', params: { entity: 'e', bundle: 'shop', name: 'price', from: 'string', to: 'number' } },
        ]);
    });

    it('changeType drop → changeFieldType transform:drop', () => {
        const d: IFieldMigrationDecision = { kind: 'changeType', entity: 'e', field: 'price', fromType: 'string', toType: 'number', convert: 'drop' };
        expect(buildFieldMigrationOps(d, ctx)).toEqual([
            { action: 'changeFieldType', params: { entity: 'e', bundle: 'shop', name: 'price', from: 'string', to: 'number', transform: 'drop' } },
        ]);
    });

    it('setDefault backfill=false → no op (the config default is persisted by the caller)', () => {
        const d: IFieldMigrationDecision = { kind: 'setDefault', entity: 'e', field: 'f', backfill: false, value: 0 };
        expect(buildFieldMigrationOps(d, ctx)).toEqual([]);
    });

    it('setDefault backfill=true → setDefault with the fill value', () => {
        const d: IFieldMigrationDecision = { kind: 'setDefault', entity: 'e', field: 'f', backfill: true, value: 0 };
        expect(buildFieldMigrationOps(d, ctx)).toEqual([
            { action: 'setDefault', params: { entity: 'e', bundle: 'shop', name: 'f', default: 0 } },
        ]);
    });

    it('setDefault with branches → carries the switch cascade', () => {
        const branches = [{ filter: { _hid: 'Filter.x', fields: { tier: { $eq: 'gold' } } }, value: 100 }];
        const d: IFieldMigrationDecision = { kind: 'setDefault', entity: 'e', field: 'f', backfill: true, value: 0, branches };
        expect(buildFieldMigrationOps(d, ctx)).toEqual([
            { action: 'setDefault', params: { entity: 'e', bundle: 'shop', name: 'f', default: 0, branches } },
        ]);
    });

    it('remove drop → removeField without strategy (Mongo $unset)', () => {
        const d: IFieldMigrationDecision = { kind: 'remove', entity: 'e', field: 'f', strategy: 'drop' };
        expect(buildFieldMigrationOps(d, ctx)).toEqual([
            { action: 'removeField', params: { entity: 'e', bundle: 'shop', name: 'f' } },
        ]);
    });

    it('remove keep → removeField strategy:keep (values orphaned)', () => {
        const d: IFieldMigrationDecision = { kind: 'remove', entity: 'e', field: 'f', strategy: 'keep' };
        expect(buildFieldMigrationOps(d, ctx)).toEqual([
            { action: 'removeField', params: { entity: 'e', bundle: 'shop', name: 'f', strategy: 'keep' } },
        ]);
    });

    it('data strategies emit a mutative op; config-only strategies emit only ensure*/nothing', () => {
        const data: IFieldMigrationDecision = { kind: 'remove', entity: 'e', field: 'f', strategy: 'drop' };
        expect(buildFieldMigrationOps(data, ctx).every((o) => !o.action.startsWith('ensure'))).toBe(true);
        const configOnly: IFieldMigrationDecision = { kind: 'setDefault', entity: 'e', field: 'f', backfill: false, value: 1 };
        expect(buildFieldMigrationOps(configOnly, ctx).every((o) => o.action.startsWith('ensure'))).toBe(true);
    });
});
