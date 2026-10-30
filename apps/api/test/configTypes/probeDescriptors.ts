import { CONFIG_TYPES } from 'herp-types';
import type { ConfigLinkable, ConfigTypeName, IConfigTypeInfo, MigrationAction } from 'herp-types';
import type BaseCollection from '../../src/system/fields/BaseCollection.js';
import type SchemaBase from '../../src/system/schemas/SchemaBase.js';
import { configTypeInfo, defineConfigType, type ConfigLifecycle, type IConfigTypeDescriptor } from '../../src/system/configTypes/defineConfigType.js';
import { LIFECYCLE_OWNERS, isLifecycleSlot } from '../../src/system/configTypes/lifecycle.js';

/**
 * @file Probe descriptors for the specs that prove a consult point asks ConfigTypeRegistry first:
 * Counter as a migration type, as Q3 (a) would make it — `ensureCounter` / `removeCounter`, filed
 * in `<bundle>/counters/`, its keys written in rule order — `resolutionProbe`, any descriptor
 * restated as linkable true, "server" or false, with its own cache flag, resolver noun, lookup or
 * schema class, and `rowProbe`, any migration type as its CONFIG_TYPES row states it, for the
 * capture and the config events, in the lifecycle slot (or under the owner) the type takes today
 * (`lifecycleOf`). Registered only inside a test and removed again with `resetForTests`.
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


/** The identity a row probe names its documents by; default `name`, a translation by `language`. */
export type RowProbeIdentity = 'name' | 'language';

/**
 * `type` as a migration type as its CONFIG_TYPES row states it — capture order, migration flag —
 * and named by `identity`, which is all a capture and the config events read. No keys, and never
 * written: its operations throw, so a probe that reaches a writer fails loud. `info` restates the
 * row (a type that is no migration type yet needs `migration: true`).
 */
export function rowProbe(
    type: ConfigTypeName,
    identity: RowProbeIdentity = type === 'translation' ? 'language' : 'name',
    info: Partial<Pick<IConfigTypeInfo, 'capture' | 'migration'>> = {},
): IConfigTypeDescriptor {
    const notWritten = async (): Promise<never> => {
        throw new Error(`rowProbe("${type}") is never written`);
    };
    return defineConfigType({
        info: { ...configTypeInfo(type), ...info },
        noun: type, nounCapitalized: type.charAt(0).toUpperCase() + type.slice(1),
        schema: async () => {
            throw new Error(`rowProbe("${type}") has no schema`);
        },
        runtime: async () => ({ getById: () => undefined }),
        lifecycle: lifecycleOf(type),
        persistence: {
            kind: 'migration', identity: [identity], writeIdentifiers: [identity, 'type'], keys: [],
            remove: 'soft', changeKind: 'keys',
            hooks: { ensure: notWritten, remove: notWritten, changeKind: notWritten },
        },
    });
}

/** The lifecycle a type takes today: its own slot, or its owner's (layoutEmbedded, LIFECYCLE_OWNERS). */
export function lifecycleOf(type: ConfigTypeName): ConfigLifecycle {
    const owner = LIFECYCLE_OWNERS[type];
    if (owner) {
        return { owner };
    }
    if (!isLifecycleSlot(type)) {
        throw new Error(`lifecycleOf("${type}"): the type has neither a lifecycle slot nor an owner`);
    }
    return { slot: type };
}

/** A row probe of every migration type of CONFIG_TYPES. */
export function everyRowProbe(): Array<IConfigTypeDescriptor> {
    return CONFIG_TYPES.flatMap((row) => (row.migration ? [rowProbe(row.type)] : []));
}
