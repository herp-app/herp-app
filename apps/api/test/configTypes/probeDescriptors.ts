import type { MigrationAction } from 'herp-types';
import { configTypeInfo, defineConfigType } from '../../src/system/configTypes/defineConfigType.js';

/**
 * @file Probe descriptors of a type no switch of the core knows, for the specs that prove a consult
 * point asks ConfigTypeRegistry first: Counter as a migration type, as Q3 (a) would make it —
 * `ensureCounter` / `removeCounter`, filed in `<bundle>/counters/`, its keys written in rule order.
 * Registered only inside a test and removed again with `resetForTests`.
 */

/** An action no CONFIG_TYPES row declares yet (`ensureCounter`), typed as the action it is to become. */
export function futureMigrationAction(action: string): MigrationAction {
    return action as MigrationAction;
}

/** Counter as a migration type: an action only the registry knows, since the core's switches do not. */
export const counterProbe = defineConfigType({
    info: { ...configTypeInfo('counter'), migration: true, capture: { order: 135 } },
    noun: 'counter', nounCapitalized: 'Counter',
    schema: async () => {
        throw new Error('No CounterSchema exists yet: the migration layer never loads a schema');
    },
    runtime: async () => ({ getById: () => undefined }),
    lifecycle: { slot: 'counter' },
    persistence: {
        kind: 'migration', identity: ['name'], writeIdentifiers: ['name', 'type'],
        keys: [{ key: 'period' }, { key: 'start', onCreate: 'defined' }, { key: 'deleted', onCreate: 'omit', param: false }],
        remove: 'soft', changeKind: 'keys',
    },
});
