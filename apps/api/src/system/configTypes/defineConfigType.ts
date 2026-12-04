import _ from 'lodash';
import { CONFIG_TYPES, FEATURE_KEY } from 'herp-types';
import type {
    ConfigCapture, ConfigChangeKind, ConfigLinkable, ConfigTypeName, IConfigTypeInfo, IMigrationOperationParams,
} from 'herp-types';
import type BaseCollection from '../fields/BaseCollection.js';
import type SchemaBase from '../schemas/SchemaBase.js';
import type { ConfigOperationContext } from '../migrations/configOperations/types.js';
import type { IConfigKeyRule } from './keyRules.js';
import { isLifecycleSlot, type LifecycleSlot } from './lifecycle.js';

/**
 * @file The shape of a configuration type descriptor and `defineConfigType`, which checks one when
 * it is defined. A descriptor states everything the core does with a configuration type in one
 * place — how its documents are written (key rules, identity, remove), where it boots and reloads,
 * how a capture ships it, whether and how the Resolver links it — on top of its herp-types
 * `CONFIG_TYPES` row, which it never repeats. A type written through migrations carries the key
 * `feature` unless it opts out (`featureKey: false`), see `carriesFeatureKey`. A type that opts out
 * with `'marker'` takes the key in a delivered package as the marker of its unit only, see
 * `marksFeatureUnit`. Pure: type imports
 * only besides herp-types and the lifecycle table. Schema classes and services are reached through
 * lazy loaders. This avoids the import cycle between Schema and the field barrel.
 */

/**
 * What the owning service offers the registry: its reload and the lookup by hid. Booting is no part
 * of it: bootstrap.ts boots every lifecycle slot by an explicit line of its own.
 */
export interface IConfigTypeRuntime<B extends BaseCollection = BaseCollection> {
    reload?(): Promise<void>;
    getById(hid: string): B | undefined | Promise<B | undefined>;
    /**
     * The names that hold state outside the configuration, whether or not a document defines them
     * (a counter exists from its first draw on), across the whole installation — every tenant.
     * Asked for a globally named type only (`nameScope: 'global'`), by validateAppConfigurations:
     * a delivery may not define a name that already holds state its own bundle does not define.
     * Required for such a type (ConfigTypeRegistry.namesInUse throws without it); one that keeps no
     * state answers an empty set.
     */
    namesInUse?(): Promise<ReadonlySet<string>>;
}

export type { LifecycleSlot };

/**
 * Booted and reloaded in the LIFECYCLE_SLOTS slot named after the type, or loaded by another type's
 * service (layoutEmbedded by layout, LIFECYCLE_OWNERS) — an owner the registry need not hold.
 */
export type ConfigLifecycle = { readonly slot: LifecycleSlot } | { readonly owner: ConfigTypeName };

/**
 * Full overrides for the types the generic writer does not fit (bundle, entity, field, translation).
 * All three are required for an identity other than the name and for a row of capture `'special'`.
 */
export interface IConfigOperationHooks {
    ensure?(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void>;
    remove?(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void>;
    changeKind?(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind>;
}

/** Written through `ensure<Type>` / `remove<Type>` migration operations into the bundle's folder. */
export interface IMigrationPersistence {
    readonly kind: 'migration';
    /** The keys besides `type` and `bundle` a document is found by: `['name']`, or `['language']` (translation). */
    readonly identity: ReadonlyArray<'name' | 'language'>;
    /** The keys FileAdapter.writeFile picks the document to replace by in a multi-document file. */
    readonly writeIdentifiers: ReadonlyArray<string>;
    /**
     * `'bundle'` (default): a name names a document within its bundle. `'global'`: the type's consumer
     * addresses documents by name alone (counter, `{{index(name)}}`), so an app delivery may not
     * define a name another bundle already defines, nor one whose state exists without a definition
     * of its own bundle (the runtime's `namesInUse`; validateAppConfigurations).
     */
    readonly nameScope?: 'bundle' | 'global';
    /**
     * File name of a created document without `.yml`; default `<name>.<type>`. It may lead into one
     * folder below the row folder (feature: `<name>/<name>.feature`), which the create makes. Without
     * a file name of its own a type is created in its row folder only.
     */
    readonly fileName?: (params: IMigrationOperationParams) => string;
    /**
     * Default: a document of the type names the feature it belongs to in `feature`, and every writer
     * handles that key alike (keyRules.featureKeyUpdateOf). `false`: a document of the type never
     * carries the key, and no writer writes or compares it. That is the bundle, which is the core
     * itself, and the feature. `'marker'`: no writer writes or compares the key either, but in a
     * delivered package it marks the unit that delivers the document. That is the translation,
     * which is one document per bundle and language for the core and all features: the selection
     * merges the translations of the selected units into it.
     */
    readonly featureKey?: false | 'marker';
    /** The persisted keys besides _hid/type/bundle/feature/name/label, in the order an update sets them. */
    readonly keys: ReadonlyArray<IConfigKeyRule>;
    /** The order a create writes them in, when it differs from `keys` (assetType). */
    readonly createOrder?: ReadonlyArray<string>;
    /** `'soft'`: `deleted: true` written into the document; `'unlink'`: the whole file is removed. */
    readonly remove: 'soft' | 'unlink';
    /**
     * `'keys'`: the shared comparison of `configChangeKind` (helpers.storedChangeKind) over
     * `changeKindKeys`. `'clearAware'`: a cleared param (the key rule's Emptiness) equals an absent
     * key, a present key makes it an update (workflow). A change of the key `feature` is an update
     * for both, unless the type opts out.
     */
    readonly changeKind: 'keys' | 'clearAware';
    /** The keys the change detection compares; default `label` and every key. */
    readonly changeKindKeys?: ReadonlyArray<string>;
    readonly hooks?: IConfigOperationHooks;
}

/**
 * Written by its owning service through ConfigurationDAO into the row's root folder — the documented
 * exception to "configuration is written through MigrationService" (app, appInstance, appSettings).
 */
export interface IDaoPersistence {
    readonly kind: 'dao';
    /** `'raw'`: ConfigurationDAO.getAll (no `{{config()}}` substitution); `'substituted'`: ConfigurationService. */
    readonly read: 'raw' | 'substituted';
}

export interface INoPersistence {
    readonly kind: 'none';
}

export type ConfigPersistence = IMigrationPersistence | IDaoPersistence | INoPersistence;

/** What a type definition states; `defineConfigType` adds what its herp-types row says. */
export interface IConfigTypeDefinition<B extends BaseCollection = BaseCollection> {
    /** The herp-types row: type, prefix, folder, migration flag, linkable and capture are read from it. */
    readonly info: IConfigTypeInfo;
    /**
     * `Field__<fieldType>` style: every prefix starting with `<prefix>__` belongs to the type, and only
     * those. The bare prefix names no document, so a hid of it stays an unknown prefix in any letter case.
     */
    readonly prefixFamily?: boolean;
    /** The type in log lines (`Updated asset type "x"`). */
    readonly noun: string;
    /** The type in the "not found" error of a remove (`Asset type "x" not found`). */
    readonly nounCapitalized: string;
    /** The type in the Resolver's "could not be resolved" error; default the yml type. */
    readonly resolverNoun?: string;
    /** Whether the Resolver caches resolved documents. Default true, false for `dao` types. */
    readonly cache?: boolean;
    /**
     * Lazy: the schema class; loaded once by `ConfigTypeRegistry.loadRuntime()`. Only a prefix family
     * may leave it out: each member has a schema of its own, and SchemaService answers nothing for the type.
     */
    readonly schema?: () => Promise<new () => SchemaBase>;
    /** Lazy: the owning service's reload and lookup by hid. */
    readonly runtime: () => Promise<IConfigTypeRuntime<B>>;
    readonly lifecycle: ConfigLifecycle;
    readonly persistence: ConfigPersistence;
}

/** A checked descriptor: the definition plus what its herp-types row says, read once. */
export interface IConfigTypeDescriptor<B extends BaseCollection = BaseCollection> extends IConfigTypeDefinition<B> {
    readonly type: string;
    readonly prefix: string;
    /**
     * `true`: resolvable, populated into outputs, primeable from payloads. `'server'`: resolvable by
     * server code only — populate keeps the hid and payload primes are refused (the Resolver owns that
     * gate). `false`: registered (writer, lifecycle, capture) but not resolvable.
     */
    readonly linkable: ConfigLinkable;
    readonly capture: ConfigCapture;
    readonly resolverNoun: string;
    readonly cache: boolean;
}


/**
 * Whether a document of the type carries the key `feature`: every type written through migrations,
 * unless its persistence opts out with `featureKey: false` or `'marker'`. A type no migration writes
 * (app, appInstance, appSettings, list) never carries it.
 */
export function carriesFeatureKey(descriptor: Pick<IConfigTypeDefinition, 'persistence'>): boolean {
    return descriptor.persistence.kind === 'migration' && descriptor.persistence.featureKey === undefined;
}

/**
 * Whether a delivered document of the type may name the unit it belongs to in `feature`: a type
 * that carries the key, and a type whose persistence says `featureKey: 'marker'` (the translation).
 * Validation holds the value to the same rule on both. Only the first is ever written.
 */
export function marksFeatureUnit(descriptor: Pick<IConfigTypeDefinition, 'persistence'>): boolean {
    return carriesFeatureKey(descriptor) || (descriptor.persistence.kind === 'migration' && descriptor.persistence.featureKey === 'marker');
}

/** The herp-types row of a known configuration type. */
export function configTypeInfo(type: ConfigTypeName): IConfigTypeInfo {
    const info = CONFIG_TYPES.find((row) => row.type === type);
    if (!info) {
        throw new Error(`configTypeInfo: "${type}" is no configuration type`);
    }
    return info;
}

function checkMigrationPersistence(type: string, info: IConfigTypeInfo, persistence: IMigrationPersistence): void {
    const fail = (message: string): never => {
        throw new Error(`defineConfigType("${type}"): ${message}`);
    };
    if (!('bundle' in info.folder)) {
        fail('a migration type is filed below its bundle — its row names a root folder');
    }
    if (persistence.identity.length === 0 || persistence.writeIdentifiers.length === 0) {
        fail('identity and writeIdentifiers must not be empty');
    }
    const hooks = persistence.hooks ?? {};
    const allHooks = Boolean(hooks.ensure && hooks.remove && hooks.changeKind);
    if ((persistence.identity.length !== 1 || persistence.identity[0] !== 'name') && !allHooks) {
        fail('the generic operations find documents by name — another identity needs all three hooks');
    }
    // A name identity passes the rule above, but the generic operations add a looked-up `bundle` key
    // to every identity: a hook-less Bundle descriptor would be accepted and then write wrongly.
    if (info.capture === 'special' && !allHooks) {
        fail('capture "special" needs all three hooks — the generic operations do not fit a type a capture emits by a step of its own');
    }
    // A write changes the key `feature`. A document written back by it would not be found again in
    // a file with several documents, and a second one would be appended.
    if (persistence.writeIdentifiers.includes(FEATURE_KEY)) {
        fail('"feature" is no write identifier: a writer changes the key, so no document is written back by it');
    }
    const keys = persistence.keys.map((rule) => rule.key);
    const seen = new Set<string>();
    for (const rule of persistence.keys) {
        if (['_hid', 'type', 'bundle', FEATURE_KEY, 'name', 'label'].includes(rule.key)) {
            fail(`"${rule.key}" is written by every writer alike and is no key rule`);
        }
        if (seen.has(rule.key)) {
            fail(`key "${rule.key}" is listed twice`);
        }
        seen.add(rule.key);
        if (rule.createDefault && rule.onCreate !== undefined) {
            fail(`key "${rule.key}" has both a createDefault and an onCreate rule`);
        }
    }
    if (persistence.createOrder) {
        const order = persistence.createOrder;
        if (new Set(order).size !== order.length || order.some((key) => !seen.has(key))) {
            fail('createOrder must list known keys, each once');
        }
        const missing = persistence.keys.filter((rule) => !order.includes(rule.key) && !rule.createDefault && rule.onCreate !== 'omit');
        if (missing.length) {
            fail(`createOrder leaves out ${missing.map((rule) => rule.key).join(', ')}, which a create writes`);
        }
    }
    const comparable = new Set(['label', ...keys]);
    const unknown = (persistence.changeKindKeys ?? []).filter((key) => !comparable.has(key));
    if (unknown.length) {
        fail(`changeKindKeys names unknown keys: ${unknown.join(', ')}`);
    }
}

/**
 * Check a configuration type definition and complete it from its herp-types row. Throws on a
 * definition the generic code cannot serve as stated, so a wrong descriptor fails at import.
 */
export function defineConfigType<B extends BaseCollection>(definition: IConfigTypeDefinition<B>): IConfigTypeDescriptor<B> {
    const { info, persistence } = definition;
    const type = info.type;
    if (type !== _.lowerFirst(info.prefix)) {
        throw new Error(`defineConfigType("${type}"): the type must be the lower camel case of its prefix "${info.prefix}"`);
    }
    if (info.migration !== (persistence.kind === 'migration')) {
        throw new Error(`defineConfigType("${type}"): the row says migration ${String(info.migration)}, the persistence is "${persistence.kind}"`);
    }
    if (!definition.schema && !definition.prefixFamily) {
        throw new Error(`defineConfigType("${type}"): only a prefix family may have no schema of its own`);
    }
    if (persistence.kind === 'migration') {
        checkMigrationPersistence(type, info, persistence);
    }
    if ('slot' in definition.lifecycle && (definition.lifecycle.slot !== type || !isLifecycleSlot(definition.lifecycle.slot))) {
        throw new Error(`defineConfigType("${type}"): a type boots and reloads in the lifecycle slot named after it, not in "${definition.lifecycle.slot}"`);
    }
    if (persistence.kind === 'dao' && !('root' in info.folder)) {
        throw new Error(`defineConfigType("${type}"): a dao type is filed in a root folder — its row names a bundle folder`);
    }
    return Object.freeze({
        ...definition,
        type,
        prefix: info.prefix,
        linkable: info.linkable,
        capture: info.capture,
        resolverNoun: definition.resolverNoun ?? type,
        cache: definition.cache ?? persistence.kind !== 'dao',
    });
}
