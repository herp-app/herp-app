import { contentTypeOf, hidHex, isHidOfType, type IListResponse, type IValues, type RestApiQueryString } from "herp-types";
import type { IDocumentSource, IStationery, ITemplateRef } from "./documentService.js";
import type { IPdfTemplate } from "../template/types.js";
import { currentTenant } from "herp-connect";

/**
 * @file The herp side of the document service. It reads the template and stationery documents of
 * this app's own bundle. It also reads the bytes of the assets (images and letterheads) that it
 * puts into a document, and the date pattern a language's translation sets (`dateInputFormat`).
 *
 * This is on purpose ALL this app reads. Record data comes in as a node input from the
 * workflow's fetch node. So the app needs no permission on anyone's business data and stays free
 * of domain knowledge.
 *
 * Everything is read IN THE JOB'S TENANT. Templates and stationery are normal records of a tenant.
 * A template is picked by its KEY, so one workflow serves every tenant, each with its own layout,
 * texts and letterhead under the same key. A tenant without one falls back to the one of the
 * default tenant, so a shared template is still possible. Inside a workflow node the job's tenant
 * applies to every call that names none. So the shared record, and the assets it names (uploaded
 * in the default tenant), are read in the default tenant on purpose.
 */

/** Read options of a tenant-scoped read; `null` reads the installation's default tenant on purpose. */
interface IReadOptions {
    tenant?: string | null;
}

/** The slices of herp-connect this source needs (mockable in specs). */
export interface ITemplateClient {
    getRaw<T extends IValues>(id: string, query?: RestApiQueryString, options?: IReadOptions): Promise<T>;
    listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: IReadOptions): Promise<IListResponse<T>>;
}
export interface IBinaryClient {
    getBinary(path: string, options?: IReadOptions): Promise<{ data: Buffer; contentType?: string }>;
    /** A JSON route of herp, here the translations of a language. */
    get<T>(path: string): Promise<{ data: T }>;
}

/** The translation key of the short date pattern, the one herp's screens use too. */
const DATE_PATTERN_KEY = "dateInputFormat";

const BUNDLE = "pdf";
const TEMPLATE_ENTITY = "pdfTemplate";
const STATIONERY_ENTITY = "pdfStationery";

/** Fields of `pdfTemplate` (see config/fields/). */
const TEMPLATE_FIELD = "templateDocument";
const TEMPLATE_KEY_FIELD = "templateKey";
const TEMPLATE_ACTIVE_FIELD = "templateActive";
const TEMPLATE_STATIONERY_FIELD = "templateStationery";

/** Fields of `pdfStationery`. */
const STATIONERY_KEY_FIELD = "stationeryKey";
const STATIONERY_ACTIVE_FIELD = "stationeryActive";
const STATIONERY_FIRST_DOCUMENT = "stationeryFirstDocument";
const STATIONERY_FOLLOWING_DOCUMENT = "stationeryFollowingDocument";
const STATIONERY_FIRST_ASSET = "stationeryLetterheadFirst";
const STATIONERY_FOLLOWING_ASSET = "stationeryLetterheadFollowing";

/** The type of an asset hid. */
const ASSET_TYPE = contentTypeOf("system", "assets");

/** An asset field's value as a hid — populated or not. */
function assetHidOf(value: unknown): string | undefined {
    if (typeof value === "string" && value.length > 0) return value;
    if (value && typeof value === "object") {
        const hid = (value as { _hid?: unknown })._hid;
        if (typeof hid === "string" && hid.length > 0) return hid;
    }
    return undefined;
}

function safeParse(value: string): unknown {
    try {
        return JSON.parse(value);
    } catch {
        return undefined;
    }
}

/** A stored document: parsed when it travelled as text (hand-edited yml, an import). */
function readDocument(value: unknown): IPdfTemplate | undefined {
    const parsed = typeof value === "string" ? safeParse(value) : value;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    return parsed as IPdfTemplate;
}

/** One page kind of a stationery record: an upload, a designed document, or nothing. */
function stationeryPage(asset: unknown, document: unknown): { asset?: string; document?: IPdfTemplate } {
    const hid = assetHidOf(asset);
    const parsed = readDocument(document);
    return {
        ...(hid ? { asset: hid } : {}),
        ...(parsed && Array.isArray(parsed.blocks) ? { document: parsed } : {}),
    };
}

export class HerpDocumentSource implements IDocumentSource {

    constructor(private readonly _content: ITemplateClient, private readonly _rest: IBinaryClient) {}

    public async template(ref: ITemplateRef, tenant?: string): Promise<IPdfTemplate> {
        const record = ref.hid
            ? await this._content.getRaw(ref.hid, undefined, { tenant })
            : await this._byKey(TEMPLATE_ENTITY, TEMPLATE_KEY_FIELD, TEMPLATE_ACTIVE_FIELD, ref.key ?? "", tenant);
        const name = ref.hid ?? `${TEMPLATE_KEY_FIELD} "${ref.key}"`;
        if (!record) throw new Error(`No active template ${name} in this tenant`);
        const template = readDocument(record[TEMPLATE_FIELD]);
        if (!template) throw new Error(`Template ${name} carries no readable template document`);
        // Told apart on purpose: broken JSON is a different mistake from a
        // document that parses but has nothing to print.
        if (!Array.isArray(template.blocks)) throw new Error(`Template ${name} has no blocks`);
        return withRecordStationery(template, record);
    }

    public async stationery(key: string, tenant?: string): Promise<IStationery | undefined> {
        const record = await this._byKey(STATIONERY_ENTITY, STATIONERY_KEY_FIELD, STATIONERY_ACTIVE_FIELD, key, tenant);
        if (!record) return undefined;
        return {
            first: stationeryPage(record[STATIONERY_FIRST_ASSET], record[STATIONERY_FIRST_DOCUMENT]),
            // Empty means "same as the first page" — the service falls back to it.
            following: stationeryPage(record[STATIONERY_FOLLOWING_ASSET], record[STATIONERY_FOLLOWING_DOCUMENT]),
        };
    }

    /** The translation's `dateInputFormat` of a language; undefined when it is unset or unreadable. */
    public async datePattern(language: string): Promise<string | undefined> {
        try {
            const { data } = await this._rest.get<{ strings?: Record<string, unknown> }>(`/translations/${encodeURIComponent(language)}`);
            const value = data?.strings?.[DATE_PATTERN_KEY];
            // An untranslated key reads as the key itself.
            if (typeof value !== "string" || value.trim() === "" || value === DATE_PATTERN_KEY) return undefined;
            return value.trim();
        } catch {
            // A language without a translation answers with an error: the document takes the default.
            return undefined;
        }
    }

    public async asset(hid: string, preview: boolean, tenant?: string): Promise<{ data: Buffer; contentType: string } | undefined> {
        const id = isHidOfType(hid, ASSET_TYPE) ? hidHex(hid) : hid;
        const path = `/assets/${id}/${preview ? "preview" : "blob"}`;
        // A shared template or stationery of the default tenant (see _byKey) names the default
        // tenant's assets, which the job's tenant cannot read: those are read there next.
        const attempts: IReadOptions[] = tenant || currentTenant() ? [{ tenant }, { tenant: null }] : [{ tenant }];
        for (const options of attempts) {
            try {
                const result = await this._rest.getBinary(path, options);
                return { data: result.data, contentType: result.contentType ?? "application/octet-stream" };
            } catch {
                // Next attempt. A single unreadable image must not cost the document; the
                // renderer leaves it out. The letterhead is the exception and fails in the
                // document service, where that decision belongs.
            }
        }
        return undefined;
    }


    /**
     * The active record of `key` in this tenant, else the default tenant's.
     *
     * The fallback is what makes a shared template possible: an installation keeps one "offer" in
     * its default tenant, and only a tenant that wants a different one creates its own.
     */
    private async _byKey(
        entity: string,
        keyField: string,
        activeField: string,
        key: string,
        tenant?: string,
    ): Promise<IValues | undefined> {
        if (key.length === 0) return undefined;
        const params: RestApiQueryString = {
            filter: JSON.stringify({ fields: { [keyField]: { $eq: key }, [activeField]: { $ne: false } } }),
            limit: 1,
        };
        const own = await this._content.listRaw(BUNDLE, entity, params, { tenant });
        if (own.data[0]) return own.data[0];
        // Inside a workflow node the job's tenant applies to every call that names none — so the
        // shared record has to be asked for in the default tenant explicitly.
        if (!tenant && !currentTenant()) return undefined;
        const shared = await this._content.listRaw(BUNDLE, entity, params, { tenant: null });
        return shared.data[0];
    }
}


/**
 * What the RECORD says about the paper wins over what the JSON says: the
 * stationery key is what an author picks in the form, so a stale key in the
 * document must not shadow it.
 */
function withRecordStationery(template: IPdfTemplate, record: IValues): IPdfTemplate {
    const key = typeof record[TEMPLATE_STATIONERY_FIELD] === "string"
        ? (record[TEMPLATE_STATIONERY_FIELD] as string).trim()
        : "";
    if (key.length === 0) return template;
    return { ...template, page: { ...template.page, stationery: key } };
}
