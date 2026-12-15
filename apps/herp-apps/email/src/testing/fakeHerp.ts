import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { IMailContentClient, IMailRestClient } from "../mails/herpSource.js";
import { contentTypeOf, hidType, toHid } from "herp-types";
import { currentTenant } from "herp-connect";

/**
 * @file An in-memory herp for the specs: content records per tenant with the
 * `fields` filters this app sends ($eq, $ne, $in, $exists), writes that record
 * their author, the unique `mailImapKey` (a second record with the same key is
 * refused with a 409, as the core's unique index does), asset bytes and the
 * strings of a language's translation. Calls
 * resolve their tenant the way herp-connect does — the one named, `null` for
 * the default, else the tenant of the work in progress. The password fields
 * are secrets as in the core: their values go to a secret store, a read shows
 * only `{ $secretStatus: "set" }`, and revealSecret gives the value back.
 * Tenants and users belong to no tenant, as in the core. softDelete marks a
 * record deleted the way a delete in the herp UI does: lists leave it out, but
 * its `mailImapKey` still takes the unique index.
 *
 * Vocabularies are records of no tenant, as in the core. The REST routes that
 * create one and add a term behave like the core's: the key is made from the
 * label, an existing label gives back its term, a retired one is refused. A
 * write of `mailTags` is checked against the vocabulary "mailTags" once it
 * exists, like the core's vocabulary field: an unknown or retired key is
 * refused with a 400, unless the record holds it at that place already.
 * `vocabularyDown` makes every vocabulary call fail, as when herp is away.
 */

type Options = { tenant?: string | null };

const DEFAULT = "default";

/** The secret fields of this app. */
const SECRET_FIELDS = ["mailboxPassword", "sendAccountPassword"];

/** Entities that belong to no tenant (`disableTenantScope`): read from any tenant's work. */
const UNSCOPED = [contentTypeOf("email", "sendAccount"), contentTypeOf("system", "tenants"), contentTypeOf("system", "users"), contentTypeOf("system", "vocabularies")];

/** One term of a vocabulary record. */
type Term = { label?: string; active?: boolean };

/** Fields that hold terms of a vocabulary, by the vocabulary's name. */
const VOCABULARY_FIELDS: Record<string, string> = { mailTags: "mailTags" };

/** The core's key of a new term (VocabularyResolver.toTermKey): made from the label, numbered when taken. */
function termKey(label: string, taken: string[]): string {
    const base = label
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/ß/g, "ss")
        .replace(/[^A-Za-z0-9]+(.)?/g, (_all, next?: string) => (next ? next.toUpperCase() : ""))
        .replace(/^[0-9]+/, "");
    const candidate = base ? `${base[0]?.toLowerCase() ?? ""}${base.slice(1)}` : "term";
    if (!taken.includes(candidate)) return candidate;
    let index = 2;
    while (taken.includes(`${candidate}${index}`)) index++;
    return `${candidate}${index}`;
}

function unscoped(hid: string): boolean {
    return UNSCOPED.includes(hidType(hid));
}

function tenantOf(options?: Options): string {
    if (options?.tenant === null) return DEFAULT;
    return options?.tenant || currentTenant() || DEFAULT;
}

function matches(record: IValues, filter: string | undefined): boolean {
    if (!filter) return true;
    const { fields } = JSON.parse(filter) as { fields?: Record<string, { $eq?: unknown; $ne?: unknown; $in?: unknown[]; $exists?: boolean }> };
    return Object.entries(fields ?? {}).every(([key, condition]) => {
        if ("$eq" in condition) return record[key] === condition.$eq;
        if ("$ne" in condition) return record[key] !== condition.$ne;
        // On a list field `$in` matches when any entry is among the values, as in Mongo.
        if ("$in" in condition) {
            const value = record[key];
            return Array.isArray(value) ? value.some((entry) => (condition.$in ?? []).includes(entry)) : (condition.$in ?? []).includes(value);
        }
        if ("$exists" in condition) return (record[key] !== undefined && record[key] !== null) === condition.$exists;
        return true;
    });
}

/** A missing record as herp-connect reports it: an axios error with the core's 404. */
function notFound(id: string): Error {
    return Object.assign(new Error(`404 ${id}`), { response: { status: 404, data: { message: `${id} not found` } } });
}

/** A refusal shaped like herp-connect's: an axios error with the core's 409. */
function conflict(message: string): Error {
    return Object.assign(new Error(message), { response: { status: 409, data: { message } } });
}

/** A validation error of the core, as herp-connect reports it: an axios error with a 400. */
function invalid(message: string): Error {
    return Object.assign(new Error(`400 ${message}`), { response: { status: 400, data: { message } } });
}

/** herp away: an axios error with a 503. */
function unavailable(path: string): Error {
    return Object.assign(new Error(`503 ${path}`), { response: { status: 503, data: { message: "Service unavailable" } } });
}

export class FakeHerp {

    /** Records by hid, each with its tenant. */
    public readonly records = new Map<string, { tenant: string; values: IValues }>();

    /** Asset bytes by id; one with a `tenant` is readable only there, like the core's tenant-scoped assets. */
    public readonly assets = new Map<string, { filename: string; mimeType: string; data: Buffer; tenant?: string; preview?: { mimeType: string; data: Buffer } }>();

    /** Secret values by `<hid>/<field>`, as the core's secret store keeps them. */
    public readonly secrets = new Map<string, string>();
    /** The strings of a language's translation, as `GET /translations/:language` hands them out. */
    public readonly translations = new Map<string, Record<string, string>>();

    /** Every reveal of a secret, as `<hid>/<field>`, in order. */
    public readonly reveals: string[] = [];

    /** Every write, in order. */
    public readonly writes: Array<{ op: "create" | "update" | "delete"; hid: string; tenant: string; values: Record<string, unknown> }> = [];

    /** Every call on a vocabulary route, as `POST <path> <label or name>`, in order. */
    public readonly vocabularyCalls: string[] = [];

    /** Makes every vocabulary read and call fail with a 503. */
    public vocabularyDown = false;

    private _counter = 0;

    /** Adds a vocabulary record (no tenant) with these terms. */
    public addVocabulary(name: string, terms: Record<string, Term> = {}, label = name): string {
        return this.add("vocabularies", { name, label, terms }, DEFAULT, "system");
    }

    /** The terms of a vocabulary by its name or hid; undefined when there is none. */
    public terms(vocabulary: string): Record<string, Term> | undefined {
        return this._vocabulary(vocabulary)?.values.terms as Record<string, Term> | undefined;
    }

    private _vocabulary(vocabulary: string): { tenant: string; values: IValues } | undefined {
        const type = contentTypeOf("system", "vocabularies");
        for (const [hid, record] of this.records) {
            if (hidType(hid) === type && record.values.deleted !== true && (hid === vocabulary || record.values.name === vocabulary)) return record;
        }
        return undefined;
    }

    /** Refuses a write of a vocabulary field whose key is not an active term, as the core's field does. */
    private _checkTerms(values: Record<string, unknown>, before?: IValues): void {
        for (const [field, vocabulary] of Object.entries(VOCABULARY_FIELDS)) {
            const value = values[field];
            if (!Array.isArray(value)) continue;
            const terms = this.terms(vocabulary);
            if (!terms) continue;
            const stored = Array.isArray(before?.[field]) ? before[field] as unknown[] : [];
            value.forEach((key, index) => {
                if (typeof key !== "string" || key === stored[index]) return;
                const term = terms[key];
                if (!term) throw invalid(`"${key}" is not a value of the vocabulary "${vocabulary}".`);
                if (term.active === false) throw invalid(`"${term.label ?? key}" is no longer offered and cannot be selected.`);
            });
        }
    }

    public add(entity: string, values: Record<string, unknown>, tenant = DEFAULT, bundle = "email"): string {
        const hid = toHid(contentTypeOf(bundle, entity), String(++this._counter).padStart(24, "0"));
        this.records.set(hid, { tenant, values: { ...this._keepSecrets(hid, values), _hid: hid } });
        return hid;
    }

    /** The values with every secret moved into the secret store; the record keeps only its status. */
    private _keepSecrets(hid: string, values: Record<string, unknown>): Record<string, unknown> {
        const kept = { ...values };
        for (const field of SECRET_FIELDS) {
            const value = kept[field];
            if (typeof value !== "string") continue;
            this.secrets.set(`${hid}/${field}`, value);
            kept[field] = { $secretStatus: "set" };
        }
        return kept;
    }

    /** The records of an entity in a tenant. */
    public all(entity: string, tenant = DEFAULT, bundle = "email"): IValues[] {
        return [...this.records.entries()]
            .filter(([hid, record]) => hidType(hid) === contentTypeOf(bundle, entity) && record.tenant === tenant)
            .map(([, record]) => record.values);
    }

    private _checkUnique(hid: string | undefined, values: Record<string, unknown>): void {
        const key = values.mailImapKey;
        if (key === undefined) return;
        for (const [other, record] of this.records) {
            if (other !== hid && record.values.mailImapKey === key) throw conflict(`Another record of "email__mail" already has this value for "mailImapKey", which must be unique.`);
        }
    }

    /** Deletes a record the way the core does: it stays with `deleted: true`, lists leave it out. */
    public softDelete(hid: string): void {
        const found = this.records.get(hid);
        if (!found) throw new Error(`404 ${hid}`);
        found.values = { ...found.values, deleted: true };
    }

    public get(hid: string): IValues | undefined {
        return this.records.get(hid)?.values;
    }

    public readonly content: IMailContentClient = {
        getRaw: async <T extends IValues>(id: string, _query?: RestApiQueryString, options?: Options): Promise<T> => {
            const found = this.records.get(id);
            if (!found || (!unscoped(id) && found.tenant !== tenantOf(options))) throw notFound(id);
            return found.values as T;
        },
        listRaw: async <T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: Options): Promise<IListResponse<T>> => {
            const type = contentTypeOf(bundle, entity);
            if (this.vocabularyDown && type === contentTypeOf("system", "vocabularies")) throw unavailable(`/content/${bundle}/${entity}`);
            const tenant = UNSCOPED.includes(type) ? undefined : tenantOf(options);
            const data = [...this.records.entries()]
                .filter(([hid, record]) => hidType(hid) === type && (tenant === undefined || record.tenant === tenant) && record.values.deleted !== true && matches(record.values, params?.filter))
                .map(([, record]) => record.values as T)
                .slice(0, params?.limit ?? 100);
            return { data, length: data.length };
        },
        createRaw: async <T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">, options?: Options): Promise<T> => {
            const tenant = tenantOf(options);
            this._checkUnique(undefined, content as Record<string, unknown>);
            this._checkTerms(content as Record<string, unknown>);
            const hid = this.add(entity, content as Record<string, unknown>, tenant, bundle);
            this.writes.push({ op: "create", hid, tenant, values: content as Record<string, unknown> });
            return this.get(hid) as T;
        },
        updateRaw: async <T extends IValues>(id: string, content: Partial<T>, options?: Options): Promise<T> => {
            const tenant = tenantOf(options);
            const found = this.records.get(id);
            if (!found || found.tenant !== tenant) throw new Error(`404 ${id}`);
            this._checkUnique(id, content as Record<string, unknown>);
            this._checkTerms(content as Record<string, unknown>, found.values);
            found.values = { ...found.values, ...this._keepSecrets(id, content as Record<string, unknown>) };
            this.writes.push({ op: "update", hid: id, tenant, values: content as Record<string, unknown> });
            return found.values as T;
        },
        deleteRaw: async <T extends IValues>(id: string, options?: Options): Promise<T> => {
            const tenant = tenantOf(options);
            const found = this.records.get(id);
            if (!found || found.tenant !== tenant) throw new Error(`404 ${id}`);
            this.records.delete(id);
            this.writes.push({ op: "delete", hid: id, tenant, values: {} });
            return found.values as T;
        },
        revealSecret: async (hid: string, path: Array<string>): Promise<string | undefined> => {
            const key = `${hid}/${path.join("/")}`;
            this.reveals.push(key);
            return this.secrets.get(key);
        },
    };

    public readonly rest: IMailRestClient = {
        get: async <T>(path: string): Promise<{ data: T }> => {
            const [, language] = /^\/translations\/([^/]+)$/.exec(path) ?? [];
            if (language !== undefined) {
                // The core answers a language without a translation with an error.
                const strings = this.translations.get(decodeURIComponent(language));
                if (!strings) throw new Error(`500 ${path}`);
                return { data: { language, strings } as T };
            }
            const asset = this.assets.get(path.replace(/^\/assets\//, ""));
            if (!asset) throw new Error(`404 ${path}`);
            return { data: { _hid: path, filename: asset.filename, blob: { mimeType: asset.mimeType } } as T };
        },
        getBinary: async (path: string, options?: Options): Promise<{ data: Buffer; contentType?: string }> => {
            const [, id, variant] = /^\/assets\/([^/]+)\/(blob|preview)$/.exec(path) ?? [];
            const asset = id ? this.assets.get(id) : undefined;
            if (!asset || (asset.tenant !== undefined && asset.tenant !== tenantOf(options))) throw new Error(`500 ${path}`);
            const bytes = variant === "preview" ? asset.preview ?? { mimeType: asset.mimeType, data: asset.data } : { mimeType: asset.mimeType, data: asset.data };
            return { data: bytes.data, contentType: bytes.mimeType };
        },
        post: async <T>(path: string, content: unknown): Promise<{ data: T }> => {
            const body = (content ?? {}) as { name?: unknown; label?: unknown };
            if (path === "/vocabularies") return { data: this._createVocabulary(body) as T };
            const [, vocabulary] = /^\/vocabularies\/([^/]+)\/terms$/.exec(path) ?? [];
            if (vocabulary !== undefined) return { data: this._addTerm(decodeURIComponent(vocabulary), body) as T };
            throw notFound(path);
        },
    };

    /** POST /vocabularies: an empty vocabulary; a taken name is refused. */
    private _createVocabulary(body: { name?: unknown; label?: unknown }): { hid: string; name: string; label: string; terms: Record<string, Term> } {
        const name = String(body.name ?? "").trim();
        this.vocabularyCalls.push(`POST /vocabularies ${name}`);
        if (this.vocabularyDown) throw unavailable("/vocabularies");
        if (!name) throw invalid("A vocabulary needs a name.");
        if (this._vocabulary(name)) throw invalid(`A vocabulary named "${name}" already exists.`);
        const label = String(body.label ?? "").trim() || name;
        return { hid: this.addVocabulary(name, {}, label), name, label, terms: {} };
    }

    /** POST /vocabularies/:vocabulary/terms: the key of the term with this label, a new one when there is none. */
    private _addTerm(vocabulary: string, body: { label?: unknown }): { key: string; label: string } {
        const label = String(body.label ?? "").trim();
        this.vocabularyCalls.push(`POST /vocabularies/${vocabulary}/terms ${label}`);
        if (this.vocabularyDown) throw unavailable(`/vocabularies/${vocabulary}/terms`);
        const record = this._vocabulary(vocabulary);
        if (!record) throw invalid(`The vocabulary "${vocabulary}" does not exist.`);
        if (!label) throw invalid("A term needs a label.");
        const terms = (record.values.terms ?? {}) as Record<string, Term>;
        const existing = Object.entries(terms).find(([, term]) => String(term.label ?? "").trim().toLowerCase() === label.toLowerCase());
        if (existing) {
            if (existing[1].active === false) throw invalid(`"${existing[1].label ?? label}" was retired by a curator and is no longer offered.`);
            return { key: existing[0], label: String(existing[1].label ?? label) };
        }
        const key = termKey(label, Object.keys(terms));
        record.values = { ...record.values, terms: { ...terms, [key]: { label, active: true } } };
        return { key, label };
    }
}
