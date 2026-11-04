import _ from "lodash";
import type { Hid } from "herp-types";
import { typeOfHidOrType } from "herp-types";
import type BaseCollection from "../fields/BaseCollection.js";
import type { IValues } from "../fields/BaseCollection.js";
import type SchemaBase from "../schemas/SchemaBase.js";
import type Entity from "../entities/Entity.js";
import type EntitySchema from "../entities/EntitySchema.js";
import type { IEntity } from "../entities/Entity.js";
import type Form from "../forms/Form.js";
import type { IForm } from "../forms/Form.js";
import type FormSchema from "../forms/FormSchema.js";
import type Bundle from "../bundles/Bundle.js";
import type BundleSchema from "../bundles/BundleSchema.js";
import type { IBundle } from "../bundles/Bundle.js";
import type Field from "../fields/Field.js";
import type { IField } from "../fields/Field.js";
import type FieldSchema from "../fields/fields/FieldSchema.js";
import type Layout from "../layout/Layout.js";
import type { ILayout } from "../layout/Layout.js";
import type LayoutSchema from "../layout/LayoutSchema.js";
import type LayoutEmbedded from "../layout/embedded/LayoutEmbedded.js";
import type LayoutEmbeddedSchema from "../layout/embedded/LayoutEmbeddedSchema.js";
import type { ILayoutEmbedded } from "../layout/embedded/LayoutEmbedded.js";
import type View from "../views/View.js";
import type ViewSchema from "../views/ViewSchema.js";
import type { IView } from "../views/View.js";
import type Workflow from "../workflows/Workflow.js";
import type WorkflowSchema from "../workflows/WorkflowSchema.js";
import type { IWorkflow } from "../workflows/Workflow.js";
import type Menu from "../menu/Menu.js";
import type MenuSchema from "../menu/MenuSchema.js";
import type { IMenu } from "../menu/Menu.js";
import type Persona from "../personas/Persona.js";
import type PersonaSchema from "../personas/PersonaSchema.js";
import type { IPersona } from "../personas/Persona.js";
import type App from "../apps/model/App.js";
import type AppSchema from "../apps/model/AppSchema.js";
import type { IApp } from "../apps/model/App.js";
import type AppInstanceSchema from "../apps/model/AppInstanceSchema.js";
import type { AppInstance } from "../apps/model/AppInstanceSchema.js";
import type { IAppInstance } from "../apps/model/appInstance.js";
import type AppSettingsSchema from "../apps/settings/AppSettingsSchema.js";
import type { AppSettings } from "../apps/settings/AppSettingsSchema.js";
import type FieldWidgetType from "../fieldWidgets/FieldWidgetType.js";
import type FieldWidgetTypeSchema from "../fieldWidgets/FieldWidgetTypeSchema.js";
import type { IFieldWidgetType } from "../fieldWidgets/FieldWidgetType.js";
import type FieldWidget from "../fieldWidgets/FieldWidget.js";
import type FieldWidgetSchema from "../fieldWidgets/FieldWidgetSchema.js";
import type { IFieldWidget } from "../fieldWidgets/FieldWidget.js";
import type Display from "../displays/Display.js";
import type DisplaySchema from "../displays/DisplaySchema.js";
import type { IDisplay } from "../displays/Display.js";
import type Dashboard from "../dashboards/Dashboard.js";
import type Timeline from "../timelines/Timeline.js";
import type TimelineSchema from "../timelines/TimelineSchema.js";
import type { ITimeline } from "../timelines/Timeline.js";
import type User from "../user/User.js";
import type ContentSchema from "../content/ContentSchema.js";
import type { IAppSettingsDocument, IUser } from "herp-types";
import type { IConfigTypeDescriptor } from "../configTypes/defineConfigType.js";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";
import { ValidationMode } from "../schemas/ISchema.js";
import { namesGuardedType } from "../permissions/guardedTypes.js";

/**
 * @file The Resolver: turns a hid into its populated BaseCollection through the service that owns
 * the type, and caches the result per hid until a write invalidates it. A config type registered
 * in ConfigTypeRegistry is resolved through its descriptor first (its runtime, its cache flag, its
 * "could not be resolved" noun); a `"server"` type only through `resolveServer` — `resolve` refuses
 * it like an unknown prefix, so a populate or a menu link keeps its hid. A `Content__` or `Field__`
 * hid is answered by its service ahead of the registry, and an unregistered prefix keeps the
 * per-type switch.
 */

/**
 * Registry of resolvable types. Each entry pairs a type name (= hid
 * prefix) with the value class returned, its schema type, and the raw
 * IValues shape. The first generic of `Resolver.resolve("Form", hid)`
 * is one of the keys here; the inferred return is the matching `value`.
 */
export interface ResolverOutputs {
    "Entity": { value: Entity; schema: EntitySchema; obj: IEntity; };
    "Bundle": { value: Bundle; schema: BundleSchema; obj: IBundle; };
    "Field": { value: Field; schema: FieldSchema; obj: IField; };
    "FieldWidgetType": { value: FieldWidgetType; schema: FieldWidgetTypeSchema; obj: IFieldWidgetType; };
    "FieldWidget": { value: FieldWidget; schema: FieldWidgetSchema; obj: IFieldWidget; };
    "Layout": { value: Layout; schema: LayoutSchema; obj: ILayout; };
    "LayoutEmbedded": { value: LayoutEmbedded; schema: LayoutEmbeddedSchema; obj: ILayoutEmbedded; };
    "Form": { value: Form; schema: FormSchema; obj: IForm; };
    "View": { value: View; schema: ViewSchema; obj: IView; };
    "Workflow": { value: Workflow; schema: WorkflowSchema; obj: IWorkflow; };
    "App": { value: App; schema: AppSchema; obj: IApp; };
    "BaseCollection": { value: BaseCollection; schema: SchemaBase; obj: IValues; };
    "User": { value: User; schema: SchemaBase; obj: IUser; };
    "Display": { value: Display; schema: DisplaySchema; obj: IDisplay; };
    "Dashboard": { value: Dashboard; schema: SchemaBase; obj: IValues; };
    "Menu": { value: Menu; schema: MenuSchema; obj: IMenu; };
    "Persona": { value: Persona; schema: PersonaSchema; obj: IPersona; };
    /** Resolvable by server code only (`linkable: "server"`): through `resolveServer`, never `resolve`. */
    "Timeline": { value: Timeline; schema: TimelineSchema; obj: ITimeline; };
    /** Resolvable by server code only: where this installation runs an app (AppService, B8a). */
    "AppInstance": { value: AppInstance; schema: AppInstanceSchema; obj: IAppInstance; };
    /** Resolvable by server code only: an app's settings, read through its settings schema (AppService). */
    "AppSettings": { value: AppSettings; schema: AppSettingsSchema; obj: IAppSettingsDocument; };
}


/**
 * Whether a hid (or the schema name it is primed under) names a guarded system type
 * (`GUARDED_TYPES`): users and their roles, api keys, logged-in device sessions and tenants decide
 * who a caller is and what it may do, so their records enter the cache only from the database. A
 * request may embed a populated `{_hid, …}` of any type in a payload or a filter, and the
 * reference fields stage such an object for the next `resolve` (`primeRaw`, `primeCache` with
 * plain values) — a forged role staged that way would answer `User.getRoles()` for every real
 * holder of that role until its hid is invalidated. The config types resolvable by server code
 * only (`isServerOnlyType`) are kept out the same way. Built instances primed by server code are
 * not affected.
 */
function isAuthoritativeSystemType(hid: string, schemaName?: string): boolean {
    return namesGuardedType(hid) || (schemaName !== undefined && namesGuardedType(schemaName))
        || isServerOnlyType(hid) || (schemaName !== undefined && isServerOnlyType(schemaName));
}


/**
 * The registered config type a hid (or a schema name) belongs to, matched like the switch below:
 * a plain prefix in any letter case, a family member as written.
 */
function registeredTypeOf(hidOrType: string): IConfigTypeDescriptor | undefined {
    return ConfigTypeRegistry.getInstance().byPrefixIgnoringCase(hidOrType);
}


/**
 * Whether a hid names a config type that is resolvable by server code only (`linkable: "server"`):
 * its documents are read from their owner alone — never handed out by `resolve`, so never
 * populated into an output, and never staged from a request's plain values, so a forged
 * `{_hid, …}` in a payload can never stand in for the stored document.
 */
function isServerOnlyType(hidOrType: string): boolean {
    return registeredTypeOf(hidOrType)?.linkable === "server";
}


/** The error of a hid no resolvable type owns — also the answer `resolve` gives a `"server"` type. */
function unknownTypePrefix(prefix: string, id: string): Error {
    return new Error(`Resolver: unknown type prefix "${prefix}" for hid "${id}"`);
}


/**
 * The hids an event names: a content write (`emitContentEvent`) puts the record's hid into
 * `payload.content` and the before/after documents as an object into `payload.data`; older
 * emitters put a hid itself into `data`. Both string slots count.
 */
export function hidsOfEventPayload(payload: Record<string, unknown> | undefined): Array<string> {
    const hids: Array<string> = [];
    for (const candidate of [payload?.content, payload?.data]) {
        if (typeof candidate === "string" && candidate !== "" && !hids.includes(candidate)) hids.push(candidate);
    }
    return hids;
}


/**
 * Single dispatch table replacing the per-type `switch` that previously
 * lived inside `ReferenceValue._resolveFromService`. Lookups are
 * case-insensitive against the hid prefix; the `Field__<fieldType>`
 * prefix family routes through the `Field` branch (it has its own
 * sub-dispatch via `FieldService.getFieldById`).
 *
 * Caching: per-hid result cached in `_cache`. Invalidation is driven by
 * EventLogService events (create/update/delete) — same semantics as the
 * old `ReferenceValue._invalidationVersions` counter, but lifted out of
 * the value class. `primeCache(hid, raw, schemaName)` is the explicit
 * entry for callers that already hold the populated raw data (test
 * setup, FieldReference.validate when an embedded object was passed in)
 * and want to short-circuit the app lookup.
 */
class ResolverImpl {

    private _cache: Map<string, BaseCollection> = new Map();
    /**
     * Populated raw values handed in synchronously by `FieldReference.validate`
     * (an embedded `{_hid, …}` object). Built lazily on the next `resolve` so a
     * just-validated reference doesn't re-fetch from the app. Kept separate
     * from `_cache` because building needs an async schema import that
     * `validate` (Joi, synchronous) can't await.
     */
    private _pendingRaw: Map<string, { raw: IValues; schemaName?: string }> = new Map();
    /**
     * Per-hid version counter bumped by `invalidate` (EventLog `update`/`create`/`delete` and
     * direct callers). A read notes it, with `_generation`, before it awaits its source and caches
     * its result only if neither moved meanwhile (`_isCurrent`): a write that landed while the read
     * was in flight may postdate what it read, so the caller gets that result, the cache does not.
     */
    private _versions: Map<string, number> = new Map();
    /**
     * Bumped by `clearCache`. That also forgets `_versions`, so a hid's version alone could come
     * back to the value a read noted before the clear.
     */
    private _generation = 0;
    private _cachedAt: Map<string, number> = new Map();
    private _listenerRegistered = false;


    private async _ensureListener() {
        if (this._listenerRegistered) return;
        // Mark registered eagerly. Even if the listener registration below
        // throws (circular import in isolated test contexts), we do NOT
        // reset the flag — the old ReferenceValue._ensureListener had the
        // same semantics. Resetting on failure caused the import chain to
        // be retried on every `resolve()`, which under config-load
        // walked the entire reference graph and turned a transient init-
        // order error into a sustained hang.
        this._listenerRegistered = true;

        try {
            const EventLogServiceModule = await import("../eventLogs/EventLogService.js");
            EventLogServiceModule.default.getInstance().on([], ["update", "create", "delete"], (event) => {
                // Reading `data` first let every content update slip past the cache: a record
                // once populated (a product's price calculation, say) stayed stale until a restart.
                for (const hid of hidsOfEventPayload(event.payload as Record<string, unknown> | undefined)) {
                    this.invalidate(hid);
                }
            });
        } catch {
            // Best-effort: no listener, but resolution still works.
            // Callers can hit `Resolver.invalidate(hid)` directly if they
            // need explicit cache eviction.
        }
    }


    /**
     * Force-evict the cache entry for a hid. Called by EventLog or
     * directly by code that just mutated the underlying entity.
     */
    public invalidate(hid: string): void {
        this._cache.delete(hid);
        this._pendingRaw.delete(hid);
        const current = this._versions.get(hid) ?? 0;
        this._versions.set(hid, current + 1);
    }


    /**
     * Drop the entire cache, and keep reads in flight from writing back what they read before.
     * Used when configurations change wholesale (MigrationService after a migration,
     * ConfigurationReloadService around each registry it rebuilds) and by tests.
     */
    public clearCache(): void {
        this._cache.clear();
        this._pendingRaw.clear();
        this._versions.clear();
        this._cachedAt.clear();
        this._generation += 1;
    }


    /** The cache state a read starts from, to check with `_isCurrent` before caching its result. */
    private _snapshot(id: string): { generation: number; version: number } {
        return { generation: this._generation, version: this._versions.get(id) ?? 0 };
    }


    /** Whether no `invalidate(id)` and no `clearCache` ran since the snapshot was taken. */
    private _isCurrent(id: string, snapshot: { generation: number; version: number }): boolean {
        return snapshot.generation === this._generation && snapshot.version === (this._versions.get(id) ?? 0);
    }

    /**
     * Synchronously stage an already-populated raw value (embedded `{_hid, …}`)
     * so the next `resolve(hid)` builds it instead of hitting the app. The
     * synchronous counterpart to `primeCache` for `validate`, which can't await.
     * Users, roles, api keys, device sessions and tenants are never staged from such a value:
     * their next `resolve` reads the database (see `isAuthoritativeSystemType`). Nor is a
     * registered config type the Resolver does not cache (`cache: false`).
     */
    public primeRaw(hid: string, raw: IValues, schemaName?: string): void {
        const id = String(hid);
        if (this._cache.has(id)) return;
        if (isAuthoritativeSystemType(id, schemaName)) return;
        if (!this._isCacheable(id)) return;
        this._pendingRaw.set(id, { raw, schemaName });
    }


    /**
     * Returns the registered schema for a hid prefix. Resolves
     * `Content__<bundle>__<entity>` against ContentService and
     * `Field__<fieldType>` against FieldService; everything else
     * goes through SchemaService.
     */
    public async getSchema<T extends keyof ResolverOutputs>(type: T | string): Promise<SchemaBase> {
        const t = String(type);
        if (t.startsWith("Content__")) {
            const [, bundle, entity] = t.split("__");
            const ContentService = await import("../content/ContentService.js");
            const schema = ContentService.default.getInstance().getContentSchemaByName(bundle, entity);
            if (!schema) throw new Error(`Resolver: no content schema for ${t}`);
            return schema;
        }
        if (t.startsWith("Field__")) {
            const FieldService = await import("../fields/FieldService.js");
            const schema = FieldService.default.getInstance().getFieldSchemaByName(t.split("__")[1]);
            if (!schema) throw new Error(`Resolver: no field schema for ${t}`);
            return schema;
        }
        const SchemaService = await import("../schemas/SchemaService.js");
        const lowered = _.lowerFirst(t);
        const schema = SchemaService.default.getInstance().getSchema(lowered as never) as SchemaBase | undefined;
        if (!schema) throw new Error(`Resolver: unknown type "${t}"`);
        return schema;
    }


    /**
     * Resolve a hid to its populated BaseCollection. Throws if the
     * reference can't be found in the source app, and for a config type
     * resolvable by server code only (`linkable: "server"`), exactly as
     * for an unknown prefix: every caller that keeps the hid on a miss
     * (populate, menu links, `BaseCollection.resolve`) keeps it for those.
     */
    public async resolve<T extends keyof ResolverOutputs>(type: T, hid: Hid<T> | string): Promise<ResolverOutputs[T]["value"]> {
        const id = String(hid);
        const typePrefix = typeOfHidOrType(id);
        if (isServerOnlyType(typePrefix)) throw unknownTypePrefix(typePrefix, id);
        return this._resolve(type, id);
    }


    /**
     * `resolve` for server code that reads a config type resolvable by server code only
     * (`linkable: "server"`) — the only way to one. What it answers must not reach an output
     * unchecked. Every other hid resolves exactly as through `resolve`.
     */
    public async resolveServer<T extends keyof ResolverOutputs>(type: T, hid: Hid<T> | string): Promise<ResolverOutputs[T]["value"]> {
        return this._resolve(type, String(hid));
    }


    private async _resolve<T extends keyof ResolverOutputs>(type: T, id: string): Promise<ResolverOutputs[T]["value"]> {
        await this._ensureListener();
        // A registered type with `cache: false` is read from its owner every time (design C5).
        const cacheable = this._isCacheable(id);
        const cached = cacheable ? this._cache.get(id) : undefined;
        if (cached) return cached as ResolverOutputs[T]["value"];
        // Every path below awaits before it caches; see `_versions`.
        const snapshot = this._snapshot(id);

        // A populated value staged by `validate` — build it instead of fetching,
        // but ONLY when it is complete. `read` strips sensitive fields (password)
        // AND enforces required fields, so an incomplete embedded object — e.g. an
        // auth-projection user missing the required realName/username, embedded as
        // createdBy/updatedBy or a login userDevice — throws. In that case we drop
        // the partial prime and fall through to an authoritative DB read rather than
        // poisoning the shared cache with the partial for every later populate.
        const pending = this._pendingRaw.get(id);
        if (pending) {
            this._pendingRaw.delete(id);
            const schema = await this.getSchema((pending.schemaName ?? typeOfHidOrType(id)) as keyof ResolverOutputs);
            try {
                const built = schema.build(pending.raw, undefined, { validationMode: ValidationMode.read });
                if (this._isCurrent(id, snapshot)) this._cache.set(id, built);
                return built as ResolverOutputs[T]["value"];
            } catch {
                // Incomplete prime — ignore it and fetch the authoritative record below.
            }
        }

        const typePrefix = typeOfHidOrType(id);
        let loaded: BaseCollection;

        if (typePrefix.startsWith("Content__")) {
            const [, bundle, entity] = typePrefix.split("__");
            const ContentService = await import("../content/ContentService.js");
            loaded = await ContentService.default.getInstance().getByNameAndId({ bundle, entity, id });
        } else if (typePrefix.startsWith("Field__")) {
            const FieldService = await import("../fields/FieldService.js");
            const field = FieldService.default.getInstance().getFieldById(id);
            if (!field) throw new Error(`Resolver: field ${id} could not be resolved`);
            loaded = field;
        } else {
            loaded = await this._resolveByPrefix(typePrefix, id);
        }

        // Special-case parity with ReferenceValue.getPopulatedData: a
        // content document in the `system/users` bundle gets wrapped in
        // the User class so callers see role helpers etc.
        if (loaded.schema?.name?.startsWith("Content__system__users")) {
            const UserModule = await import("../user/User.js");
            const schema = loaded.schema as ContentSchema;
            loaded = new UserModule.default(loaded.values as IUser, schema);
        }

        if (cacheable && this._isCurrent(id, snapshot)) this._cache.set(id, loaded);
        return loaded as ResolverOutputs[T]["value"];
    }


    /** Whether resolved documents of the hid's type are cached: false only for a registered type with `cache: false`. */
    private _isCacheable(id: string): boolean {
        return registeredTypeOf(id)?.cache !== false;
    }


    /**
     * Like `resolve`, but returns `undefined` instead of throwing when
     * the reference is missing. Useful for "soft" lookups in resolvers
     * that already handle the not-found case themselves.
     */
    public async resolveOptional<T extends keyof ResolverOutputs>(type: T, hid: Hid<T> | string): Promise<ResolverOutputs[T]["value"] | undefined> {
        try {
            return await this.resolve(type, hid);
        } catch {
            return undefined;
        }
    }


    /**
     * Plant a pre-populated BaseCollection in the cache. Used by
     * FieldReference.validate when the caller already passed the
     * embedded object (test setup, designer round-trips), and by test
     * helpers that build fake entities without a real app.
     *
     * `raw` may be either a fully-built BaseCollection or a plain
     * IValues — for plain values we run the schema through `build` to
     * produce a real instance. Plain values of users, roles, api keys,
     * device sessions and tenants are ignored: they may come from a
     * request (see `isAuthoritativeSystemType`). A built instance is
     * server-made and is cached for every type the Resolver caches —
     * not for a registered config type with `cache: false`.
     */
    public async primeCache(hid: string, raw: BaseCollection | IValues, schemaName?: string): Promise<void> {
        const id = String(hid);
        if (this._cache.has(id)) return;
        if (!this._isCacheable(id)) return;

        if (raw && typeof (raw as BaseCollection).cloneValues === "function") {
            this._cache.set(id, raw as BaseCollection);
            return;
        }

        if (isAuthoritativeSystemType(id, schemaName)) return;

        const snapshot = this._snapshot(id);
        const typePrefix = schemaName ?? typeOfHidOrType(id);
        const schema = await this.getSchema(typePrefix as keyof ResolverOutputs);
        // While the schema loaded, a write may have outdated `raw`, or a resolve cached the record.
        if (!this._isCurrent(id, snapshot) || this._cache.has(id)) return;
        try {
            // Only cache complete values — `read` enforces required and strips
            // sensitive fields, so a partial raw is rejected and a later resolve()
            // fetches the authoritative record from the DB instead.
            const built = schema.build(raw as IValues, undefined, { validationMode: ValidationMode.read });
            this._cache.set(id, built);
        } catch {
            // Incomplete raw — don't seed the shared cache with a partial.
        }
    }


    private async _resolveByPrefix(prefix: string, id: string): Promise<BaseCollection> {
        const registered = registeredTypeOf(prefix);
        if (registered && registered.linkable !== false) {
            const loaded = await (await ConfigTypeRegistry.getInstance().runtimeOf(registered.type)).getById(id);
            if (!loaded) throw new Error(`Resolver: ${registered.resolverNoun} ${id} could not be resolved`);
            return loaded;
        }
        switch (prefix.toLowerCase()) {
            case "entity": {
                const EntityService = await import("../entities/EntityService.js");
                const e = EntityService.default.getInstance().getEntityById(id);
                if (!e) throw new Error(`Resolver: entity ${id} could not be resolved`);
                return e;
            }
            case "bundle": {
                const BundleService = await import("../bundles/BundleService.js");
                const b = BundleService.default.getInstance().getBundleById(id);
                if (!b) throw new Error(`Resolver: bundle ${id} could not be resolved`);
                return b;
            }
            case "layout": {
                const LayoutService = await import("../layout/LayoutService.js");
                const l = LayoutService.default.getInstance().getLayoutById(id);
                if (!l) throw new Error(`Resolver: layout ${id} could not be resolved`);
                return l;
            }
            case "layoutembedded": {
                const LayoutService = await import("../layout/LayoutService.js");
                const l = LayoutService.default.getInstance().getLayoutEmbeddedById(id);
                if (!l) throw new Error(`Resolver: layoutEmbedded ${id} could not be resolved`);
                return l;
            }
            case "form": {
                const FormService = await import("../forms/FormService.js");
                const f = FormService.default.getInstance().getFormById(id);
                if (!f) throw new Error(`Resolver: form ${id} could not be resolved`);
                return f;
            }
            case "menu": {
                const MenuService = await import("../menu/MenuService.js");
                const m = MenuService.default.getInstance().getMenuById(id);
                if (!m) throw new Error(`Resolver: menu ${id} could not be resolved`);
                return m;
            }
            case "view": {
                const ViewService = await import("../views/ViewService.js");
                const v = ViewService.default.getInstance().getViewById(id);
                if (!v) throw new Error(`Resolver: view ${id} could not be resolved`);
                return v;
            }
            case "workflow": {
                const WorkflowConfigService = await import("../workflows/WorkflowConfigService.js");
                const w = WorkflowConfigService.default.getInstance().getWorkflowById(id);
                if (!w) throw new Error(`Resolver: workflow ${id} could not be resolved`);
                return w;
            }
            case "app": {
                const AppService = await import("../apps/AppService.js");
                const m = AppService.default.getInstance().getAppById(id);
                if (!m) throw new Error(`Resolver: app ${id} could not be resolved`);
                return m;
            }
            case "fieldwidgettype": {
                const FieldWidgetTypeService = await import("../fieldWidgets/FieldWidgetTypeService.js");
                const w = FieldWidgetTypeService.default.getInstance().getFieldWidgetTypeById(id);
                if (!w) throw new Error(`Resolver: fieldWidgetType ${id} could not be resolved`);
                return w;
            }
            case "fieldwidget": {
                const FieldWidgetService = await import("../fieldWidgets/FieldWidgetService.js");
                const w = FieldWidgetService.default.getInstance().getFieldWidgetById(id);
                if (!w) throw new Error(`Resolver: fieldWidget ${id} could not be resolved`);
                return w;
            }
            case "display": {
                const DisplayService = await import("../displays/DisplayService.js");
                const d = DisplayService.default.getInstance().getDisplayById(id);
                if (!d) throw new Error(`Resolver: display ${id} could not be resolved`);
                return d;
            }
            case "dashboard": {
                const DashboardService = await import("../dashboards/DashboardService.js");
                const d = DashboardService.default.getInstance().getDashboardById(id);
                if (!d) throw new Error(`Resolver: dashboard ${id} could not be resolved`);
                return d;
            }
            case "assettype": {
                const AssetTypeService = await import("../assetTypes/AssetTypeService.js");
                const a = AssetTypeService.default.getInstance().getAssetTypeById(id);
                if (!a) throw new Error(`Resolver: assetType ${id} could not be resolved`);
                return a;
            }
            case "persona": {
                const PersonaService = await import("../personas/PersonaService.js");
                const p = PersonaService.default.getInstance().getPersonaById(id);
                if (!p) throw new Error(`Resolver: persona ${id} could not be resolved`);
                return p;
            }
            case "user": {
                const UserService = await import("../user/UserService.js");
                const u = await UserService.default.getInstance().getUserById(id);
                if (!u) throw new Error(`Resolver: user ${id} could not be resolved`);
                return u as unknown as BaseCollection;
            }
            default:
                throw unknownTypePrefix(prefix, id);
        }
    }
}


const Resolver = new ResolverImpl();
export default Resolver;
