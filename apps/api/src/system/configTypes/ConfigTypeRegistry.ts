import _ from 'lodash';
import type { IMigrationOperationParams, MigrationAction } from 'herp-types';
import { typeFamilyOf, typeOfHidOrType } from 'herp-types';
import type BaseCollection from '../fields/BaseCollection.js';
import type { IValues } from '../fields/BaseCollection.js';
import type SchemaBase from '../schemas/SchemaBase.js';
import type { IConfigTypeDescriptor, IConfigTypeRuntime } from './defineConfigType.js';
import type { ConfigurationListKind } from './configurationListMerge.js';
import { BUILT_IN_CONFIG_TYPES } from './builtInConfigTypes.js';
import { clearedValues, configParams } from './configParams.js';
import { DaoConfigStore } from './ConfigStore.js';
import { reloadSlots, type IReloadStep, type IReloadedSlot } from './lifecycle.js';

/**
 * @file The registry of configuration types: one descriptor per type, asked by every central place
 * (migration adapter, SchemaService, Resolver, capture, config events, reload plan) instead of a per-type
 * switch. Holds BUILT_IN_CONFIG_TYPES, a descriptor for every CONFIG_TYPES row, and those places know a
 * configuration type through it alone: a type it does not hold is unknown to them. The migration
 * adapter's entity and field instructions and its removeEntity/removeField retry detectors are no
 * config type's ensure or remove and stay by name. Tests register
 * probe descriptors and restore with `resetForTests`.
 * Import-light (pure descriptors, the ConfigStore; schemas and services are loaded lazily), so the
 * capture and the migration adapter can ask it without pulling in the system graph.
 */


class ConfigTypeRegistry {
    private static _instance: ConfigTypeRegistry | undefined;

    private _byType = new Map<string, IConfigTypeDescriptor>();
    private _byPrefix = new Map<string, IConfigTypeDescriptor>();
    /** The same, keyed by the lower-cased prefix (`byPrefixIgnoringCase`, `register`'s check). */
    private _byLowerPrefix = new Map<string, IConfigTypeDescriptor>();
    private _schemas = new Map<string, new () => SchemaBase>();
    /** What `loadRuntime` loaded for a built-in descriptor; `resetForTests` hands it back with it. */
    private _builtInSchemas = new Map<IConfigTypeDescriptor, new () => SchemaBase>();
    private _runtimes = new Map<string, Promise<IConfigTypeRuntime>>();
    private _stores = new Map<string, DaoConfigStore>();

    private constructor(descriptors: ReadonlyArray<IConfigTypeDescriptor>) {
        descriptors.forEach((descriptor) => this.register(descriptor));
    }

    /** The registry, holding the built-in types from its first use on. */
    public static getInstance(): ConfigTypeRegistry {
        if (!ConfigTypeRegistry._instance) {
            ConfigTypeRegistry._instance = new ConfigTypeRegistry(BUILT_IN_CONFIG_TYPES);
        }
        return ConfigTypeRegistry._instance;
    }

    /** Add a type; a second descriptor for a type or a prefix (in any letter case) throws. */
    public register(descriptor: IConfigTypeDescriptor): void {
        if (this._byType.has(descriptor.type)) {
            throw new Error(`ConfigTypeRegistry: config type "${descriptor.type}" is registered twice`);
        }
        if (this._byLowerPrefix.has(descriptor.prefix.toLowerCase())) {
            throw new Error(`ConfigTypeRegistry: hid prefix "${descriptor.prefix}" is registered twice`);
        }
        this._byType.set(descriptor.type, descriptor);
        this._byPrefix.set(descriptor.prefix, descriptor);
        this._byLowerPrefix.set(descriptor.prefix.toLowerCase(), descriptor);
    }

    public get(type: string): IConfigTypeDescriptor | undefined {
        return this._byType.get(type);
    }

    /** The type a hid or prefix belongs to; a `prefixFamily` type registered as `Field` is reached by its members (`Field__<x>`) only, never by `Field`. */
    public byPrefix(hidOrPrefix: string): IConfigTypeDescriptor | undefined {
        const prefix = typeOfHidOrType(hidOrPrefix);
        const exact = this._byPrefix.get(prefix);
        if (exact && !exact.prefixFamily) {
            return exact;
        }
        const familyPrefix = typeFamilyOf(prefix);
        if (familyPrefix === undefined) {
            return undefined;
        }
        const family = this._byPrefix.get(familyPrefix);
        return family?.prefixFamily ? family : undefined;
    }

    /**
     * `byPrefix` the way the Resolver has always matched hids: a plain prefix in any letter case
     * (`entity.<hex>` is an Entity), a prefix family's member (`Field__<x>`) only as written, and the
     * bare prefix of a family (`field.<hex>`) in no letter case.
     */
    public byPrefixIgnoringCase(hidOrPrefix: string): IConfigTypeDescriptor | undefined {
        const found = this.byPrefix(hidOrPrefix);
        if (found) {
            return found;
        }
        const plain = this._byLowerPrefix.get(typeOfHidOrType(hidOrPrefix).toLowerCase());
        return plain?.prefixFamily ? undefined : plain;
    }

    public list(): ReadonlyArray<IConfigTypeDescriptor> {
        return [...this._byType.values()];
    }


    // ── migration layer ───────────────────────────────────────────────

    /** The registered migration type an `ensure<Type>` / `remove<Type>` action writes. */
    public operationFor(action: string): { descriptor: IConfigTypeDescriptor; verb: 'ensure' | 'remove' } | undefined {
        const match = /^(ensure|remove)([A-Z][A-Za-z0-9]*)$/.exec(action);
        if (!match) {
            return undefined;
        }
        const descriptor = this._byType.get(_.lowerFirst(match[2]));
        if (!descriptor || descriptor.persistence.kind !== 'migration') {
            return undefined;
        }
        return { descriptor, verb: match[1] as 'ensure' | 'remove' };
    }

    /**
     * The `ensure<Type>` params of a designer save of a document of a registered migration type;
     * `previous`, on an update, are the values before it (a key cleared since travels as null).
     */
    public toParams(type: string, values: IValues, bundleName: string, previous?: IValues): IMigrationOperationParams {
        return configParams(this._required(type), values, bundleName, previous);
    }

    /** The clears of a designer's input a save hands on as null (`configParams.clearedValues`). */
    public clearedValues(type: string, input: IValues): IValues {
        return clearedValues(this._required(type), input);
    }

    /**
     * The keys of a registered type that hold a configuration list, each with its kind, as the key
     * rules of the type say (`merge`). None for a type without a list and for an unknown type. The
     * lists of a field depend on its field type and are not here (`fieldListsOf`).
     */
    public configurationListsOf(type: string): Readonly<Record<string, ConfigurationListKind>> {
        const persistence = this._byType.get(type)?.persistence;
        const lists: Record<string, ConfigurationListKind> = {};
        if (persistence?.kind === 'migration') {
            for (const rule of persistence.keys) {
                if (rule.merge) {
                    lists[rule.key] = rule.merge;
                }
            }
        }
        return lists;
    }

    /** Whether a name of the registered migration type names one document across all bundles (`nameScope`). */
    public isNamedGlobally(type: string): boolean {
        const persistence = this._byType.get(type)?.persistence;
        return persistence?.kind === 'migration' && persistence.nameScope === 'global';
    }

    /**
     * The names of a globally named type that hold state outside the configuration, from its
     * runtime's `namesInUse` (one query of the owning service); undefined for a type that is not
     * named globally. Throws for a globally named type whose runtime does not answer it: an app
     * delivery checked against no state would silently take a name's state over.
     */
    public async namesInUse(type: string): Promise<ReadonlySet<string> | undefined> {
        if (!this.isNamedGlobally(type)) {
            return undefined;
        }
        const runtime = await this.runtimeOf(type);
        if (!runtime.namesInUse) {
            throw new Error(`ConfigTypeRegistry: config type "${type}" is named globally, but its runtime does not report the names holding state (namesInUse)`);
        }
        return runtime.namesInUse();
    }

    /** The param naming a document of a registered migration type (`name`, translation `language`). */
    public nameParamOf(type: string): 'name' | 'language' | undefined {
        const persistence = this._byType.get(type)?.persistence;
        return persistence?.kind === 'migration' ? persistence.identity[0] : undefined;
    }


    // ── resolution ────────────────────────────────────────────────────

    /** Load the schema class of every registered type that has one once (boot and TestSetup await it). */
    public async loadRuntime(): Promise<void> {
        for (const descriptor of this._byType.values()) {
            if (descriptor.schema && !this._schemas.has(descriptor.type)) {
                const schema = await descriptor.schema();
                this._schemas.set(descriptor.type, schema);
                if (BUILT_IN_CONFIG_TYPES.includes(descriptor)) {
                    this._builtInSchemas.set(descriptor, schema);
                }
            }
        }
    }

    /** The schema class of a registered type (after `loadRuntime`); undefined for an unregistered one and a prefix family without one. */
    public schemaClassOf(type: string): (new () => SchemaBase) | undefined {
        if (!this._byType.get(type)?.schema) {
            return undefined;
        }
        const schema = this._schemas.get(type);
        if (!schema) {
            throw new Error(`ConfigTypeRegistry: the schema of "${type}" was asked for before loadRuntime()`);
        }
        return schema;
    }

    /**
     * The document of a hid of a resolvable registered type (`linkable` true or `'server'`), from its
     * owning service. Who may see a `'server'` document is the Resolver's gate, not this lookup's.
     */
    public async resolve(hid: string): Promise<BaseCollection | undefined> {
        const descriptor = this.byPrefix(hid);
        if (!descriptor || descriptor.linkable === false) {
            return undefined;
        }
        return (await this.runtimeOf(descriptor.type)).getById(hid);
    }

    /** The owning service's runtime of a registered type, loaded once. */
    public runtimeOf(type: string): Promise<IConfigTypeRuntime> {
        let runtime = this._runtimes.get(type);
        if (!runtime) {
            runtime = this._required(type).runtime();
            this._runtimes.set(type, runtime);
        }
        return runtime;
    }


    // ── lifecycle ─────────────────────────────────────────────────────

    /**
     * What a configuration reload runs, in LIFECYCLE_SLOTS' reload order: a slot a registered type
     * takes reloads through that type's runtime, every other slot (in production the content schemas
     * alone, which are no config type) through the handed step of its reload name. Handed steps of no
     * slot follow, in their order. A slot with neither throws: a registry left out of a reload would
     * answer from before it.
     */
    public reloadPlan(steps: ReadonlyArray<IReloadStep>): Array<IReloadStep> {
        const slots = reloadSlots();
        const plan = slots.map((slot): IReloadStep => {
            const descriptor = this._byType.get(slot.slot);
            if (descriptor && 'slot' in descriptor.lifecycle) {
                return { name: slot.reloadName, reload: () => this._reloadThroughRuntime(descriptor, slot) };
            }
            const step = steps.find((candidate) => candidate.name === slot.reloadName);
            if (!step) {
                throw new Error(`ConfigTypeRegistry: nothing reloads the ${slot.reloadName} (lifecycle slot "${slot.slot}")`);
            }
            return step;
        });
        const slotted = new Set(slots.map((slot): string => slot.reloadName));
        return [...plan, ...steps.filter((step) => !slotted.has(step.name))];
    }

    private async _reloadThroughRuntime(descriptor: IConfigTypeDescriptor, slot: IReloadedSlot): Promise<void> {
        const runtime = await this.runtimeOf(descriptor.type);
        if (!runtime.reload) {
            throw new Error(`ConfigTypeRegistry: config type "${descriptor.type}" takes the reload slot "${slot.slot}" but its runtime has no reload`);
        }
        await runtime.reload();
    }


    // ── capture ───────────────────────────────────────────────────────

    /** The registered types a bundle capture emits, with their `ensure<Type>` and position. */
    public captureEntries(): ReadonlyArray<{ type: string; action: MigrationAction; order: number }> {
        const entries: Array<{ type: string; action: MigrationAction; order: number }> = [];
        for (const descriptor of this._byType.values()) {
            if (typeof descriptor.capture === 'object' && descriptor.persistence.kind === 'migration') {
                entries.push({ type: descriptor.type, action: `ensure${_.upperFirst(descriptor.type)}` as MigrationAction, order: descriptor.capture.order });
            }
        }
        return entries.sort((a, b) => a.order - b.order);
    }

    /** The registered types a capture skips on purpose. */
    public notCapturedTypes(): ReadonlySet<string> {
        return new Set(this.list().filter((descriptor) => descriptor.capture === 'never').map((descriptor) => descriptor.type));
    }


    // ── dao persistence ───────────────────────────────────────────────

    /** Where the owning service of a `dao` type reads and writes its documents. */
    public store(type: string): DaoConfigStore {
        const descriptor = this._required(type);
        const { persistence, info } = descriptor;
        if (persistence.kind !== 'dao' || !('root' in info.folder)) {
            throw new Error(`ConfigTypeRegistry: config type "${type}" is not persisted through the DAO`);
        }
        let store = this._stores.get(type);
        if (!store) {
            store = new DaoConfigStore(info.folder.root, persistence.read);
            this._stores.set(type, store);
        }
        return store;
    }


    // ── tests ─────────────────────────────────────────────────────────

    /**
     * Back to the given descriptors (default: the built-in ones), loaded schemas and runtimes dropped
     * — except the schema class a built-in descriptor had loaded, which comes back with it: specs
     * reset after each test while TestSetup loads the runtime once, and SchemaService keeps asking
     * the registry for a built-in type. Runtimes load again on use.
     */
    public resetForTests(descriptors: ReadonlyArray<IConfigTypeDescriptor> = BUILT_IN_CONFIG_TYPES): void {
        this._byType.clear();
        this._byPrefix.clear();
        this._byLowerPrefix.clear();
        this._schemas.clear();
        this._runtimes.clear();
        this._stores.clear();
        descriptors.forEach((descriptor) => {
            this.register(descriptor);
            const schema = this._builtInSchemas.get(descriptor);
            if (schema) {
                this._schemas.set(descriptor.type, schema);
            }
        });
    }

    private _required(type: string): IConfigTypeDescriptor {
        const descriptor = this._byType.get(type);
        if (!descriptor) {
            throw new Error(`ConfigTypeRegistry: config type "${type}" is not registered`);
        }
        return descriptor;
    }
}

export default ConfigTypeRegistry;
