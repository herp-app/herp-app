import type { ConfigLinkable, MigrationAction } from 'herp-types';
import type BaseCollection from '../../src/system/fields/BaseCollection.js';
import type SchemaBase from '../../src/system/schemas/SchemaBase.js';
import { configTypeInfo, defineConfigType, type IConfigTypeDescriptor } from '../../src/system/configTypes/defineConfigType.js';

/**
 * @file Probe descriptors for the specs that prove a consult point asks ConfigTypeRegistry first:
 * Counter as a migration type, as Q3 (a) would make it — `ensureCounter` / `removeCounter`, filed
 * in `<bundle>/counters/`, its keys written in rule order — and `resolutionProbe`, any descriptor
 * restated as linkable true, "server" or false, with its own cache flag, resolver noun, lookup or
 * schema class. Registered only inside a test and removed again with `resetForTests`.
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


/** What a resolution probe changes on the descriptor it starts from. */
export interface IResolutionProbe {
    linkable: ConfigLinkable;
    /** Default: the descriptor default (true for a migration type). */
    cache?: boolean;
    /** Default: the yml type. */
    resolverNoun?: string;
    /** The owner's lookup by hid; default the descriptor's own runtime. */
    getById?: (hid: string) => BaseCollection | undefined;
    /** The schema class; default the descriptor's own. */
    schema?: new () => SchemaBase;
}

/** `base` restated as linkable `linkable` — the herp-types row is the only place that says it. */
export function resolutionProbe(base: IConfigTypeDescriptor, probe: IResolutionProbe): IConfigTypeDescriptor {
    const { getById, schema } = probe;
    return defineConfigType({
        ...base,
        info: { ...base.info, linkable: probe.linkable },
        cache: probe.cache,
        resolverNoun: probe.resolverNoun,
        runtime: getById ? async () => ({ getById }) : base.runtime,
        schema: schema ? async () => schema : base.schema,
    });
}
