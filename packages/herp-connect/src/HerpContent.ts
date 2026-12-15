import { IBulkDryRunResult, IBulkOperationRequest, IBulkOperationStartResponse, IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { RestReadOptions } from "./api/HerpRestApi.js";
import HerpConnect from "./HerpConnect.js";
import { getHidData } from "./utils.js";
import BaseCollection from "./sdk/BaseCollection.js";
import { CONTENT_HID_IN_TEXT, referenceLabel } from "./label/referenceLabel.js";

/**
 * @file The content client of herp-connect. It reads, lists, writes and bulk changes content
 * records, gives their labels for messages, and reveals the secrets of the app's own records. Each
 * call goes to a tenant as HerpRestApi decides it: the one named in `options`, else the tenant of
 * the work in progress (the job of a workflow node), else the default tenant of the installation.
 * A call with `options` (the raw calls, the label and the secret) also takes an abort `signal` there.
 * An update may ask for no version (`skipVersion`). The core grants this only to callers with the
 * special permission `Special__content__skipVersion`. A create, update or delete may ask to start no
 * workflow (`skipWorkflowTriggering`), granted only with `Special__content__skipWorkflowTriggering`.
 * An update may keep the record's editor and save time (`keepAuditFields`), granted only with
 * `Special__content__createdFields`. The flags ride in the query string, which the request signature covers.
 */

/** Options of a create or delete: its tenant, and whether the write starts no workflow. */
export type ContentWriteOptions = RestReadOptions & {
    /**
     * Start no workflow for this write — for a bulk import whose derived values are rebuilt
     * afterwards on purpose. The core refuses it (403) unless the caller holds the special
     * permission `Special__content__skipWorkflowTriggering` with the write's action.
     */
    skipWorkflowTriggering?: boolean;
};

/** Options of an update: its tenant, whether the write records no version and whether it starts no workflow. */
export type ContentUpdateOptions = ContentWriteOptions & {
    /**
     * Record no version for this write — for bookkeeping writes (summary fields, counters), never
     * for an edit a user should be able to trace. The core refuses it (403) unless the caller
     * holds the special permission `Special__content__skipVersion` with `update`.
     */
    skipVersion?: boolean;
    /**
     * Leave the record's `updatedBy` and `updatedAt` as they are — for side data an importer writes
     * onto a record (price tiers, texts), which is no edit of it. A replayed value in the payload
     * still wins. The core refuses it (403) unless the caller holds the special permission
     * `Special__content__createdFields` with `update`.
     */
    keepAuditFields?: boolean;
};

/** The query string of a write's flags (`?skipVersion=true&skipWorkflowTriggering=true&keepAuditFields=true`), empty without one. */
function writeQuery(options: ContentUpdateOptions | undefined): string {
    const flags = [
        ...(options?.skipVersion === true ? ["skipVersion=true"] : []),
        ...(options?.skipWorkflowTriggering === true ? ["skipWorkflowTriggering=true"] : []),
        ...(options?.keepAuditFields === true ? ["keepAuditFields=true"] : []),
    ];
    return flags.length > 0 ? `?${flags.join("&")}` : "";
}

export default class HerpContent {

    constructor(private _connector: HerpConnect) {

    }

    /**
     * The label of a content document as the web shows it for a reference: the label the API
     * resolved from the entity's `defaultReferenceLabel` template (`_label`), else
     * title/label/name…, else the hid itself. For messages and logs that name records — a hid is
     * nothing a user should read. `options` go to the read: its tenant and its abort signal.
     */
    public async getLabel(hid: string, options?: RestReadOptions): Promise<string> {
        const record = await this.getRaw<IValues>(hid, undefined, options);
        return referenceLabel(record);
    }

    /** Replaces every content hid inside a text with the record's label; unknown records keep their hid. */
    public async labelize(text: string): Promise<string> {
        const hids = [...new Set(text.match(CONTENT_HID_IN_TEXT) ?? [])];
        let out = text;
        for (const hid of hids) {
            try {
                out = out.split(hid).join(await this.getLabel(hid));
            } catch {
                // an unreadable record keeps its hid — the message is still true
            }
        }
        return out;
    }

    /**
     * The value of a secret field of one of the app's own records, or undefined when none is
     * stored. Only the app that owns the record's entity gets it; keep it in memory only, never in
     * a config file or a log. `options` go to the call, such as its abort signal.
     */
    public async revealSecret(hid: string, path: Array<string>, options?: RestReadOptions): Promise<string | undefined> {
        const result = await this._connector.rest.post<{ value: string | null }>("/secrets/reveal", { owner: hid, path }, options);
        return result.data.value ?? undefined;
    }

       /**
     * Get a List of Content
     */
    public async listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: RestReadOptions): Promise<IListResponse<T>> {
        const path = `/content/${bundle}/${entity}`;
        const result = await this._connector.rest.get<IListResponse<T>>(path, params, options);
        return result.data;
    }

    
    public async getRaw<T extends IValues>(id: string, querySettings?: RestApiQueryString, options?: RestReadOptions): Promise<T> {
        const {bundle, entity} = getHidData(id);
        const path = `/content/${bundle}/${entity}/${id}`;
        const result = await this._connector.rest.get<T>(path, querySettings, options);
        return result.data;
    }

    public async createRaw<T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">, options?: ContentWriteOptions): Promise<T> {
        const path = `/content/${bundle}/${entity}` + writeQuery(options);
        const result = await this._connector.rest.post<T>(path, content, options);

        return result.data;
    }

    public async updateRaw<T extends IValues>(id: string, content: Partial<T>, options?: ContentUpdateOptions): Promise<T> {
        const {bundle, entity} = getHidData(id);
        // The flags ride in the query string, which the signature covers; the body stays the content.
        const path = `/content/${bundle}/${entity}/${id}` + writeQuery(options);
        const result = await this._connector.rest.put<T>(path, content, options);

        return result.data;
    }

    public async deleteRaw<T extends IValues>(id: string, options?: ContentWriteOptions): Promise<T> {
        const {bundle, entity} = getHidData(id);
        const path = `/content/${bundle}/${entity}/${id}` + writeQuery(options);
        const result = await this._connector.rest.delete<T>(path, options);
        return result.data;
    }

    /**
     * The hids of every entry a filter matches (same filter/search/sort
     * semantics as `listRaw`, capped by the server) — never the entries.
     */
    public async listHidsRaw(bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<string>> {
        const path = `/content/${bundle}/${entity}/hids`;
        const result = await this._connector.rest.get<IListResponse<string>>(path, params);
        return result.data;
    }

    /**
     * Apply the same field operations to many entries. `dryRun: true` answers
     * with a preview and writes nothing; otherwise the run starts on the
     * server and the answer carries its `runId` (progress is published on the
     * `bulkOperation/<runId>` shared document).
     */
    public async bulkUpdateRaw(bundle: string, entity: string, request: IBulkOperationRequest): Promise<IBulkDryRunResult | IBulkOperationStartResponse> {
        const path = `/content/${bundle}/${entity}/bulk`;
        const result = await this._connector.rest.post<IBulkDryRunResult | IBulkOperationStartResponse>(path, request);
        return result.data;
    }

    /**
     * Get a List of Content
     */
    public async list<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<BaseCollection<T>>> {
        const path = `/content/${bundle}/${entity}`;
        const result = await this._connector.rest.get<IListResponse<T>>(path, params);
        return {
            ...result.data,
            data: result.data.data.map(item => new BaseCollection(this._connector, item._hid.toString(), item))
        };
    }

    
    public async get<T extends IValues>(id: string, querySettings?: RestApiQueryString): Promise<BaseCollection<T>> {
        const values = await this.getRaw<T>(id, querySettings);
        const data = new BaseCollection<T>(this._connector, id, values);
        return data;
    }

    public async create<T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">, options?: ContentWriteOptions): Promise<BaseCollection<T>> {
        const values = await this.createRaw<T>(bundle, entity, content, options);
        const data = new BaseCollection(this._connector, values._hid.toString(), values);
        return data;
    }

    public async update<T extends IValues>(id: string, content: Partial<T>, options?: ContentUpdateOptions): Promise<BaseCollection<T>> {
        const values = await this.updateRaw<T>(id, content, options);
        const data = new BaseCollection(this._connector, values._hid.toString(), values);
        return data;
    }

    public async delete<T extends IValues>(id: string, options?: ContentWriteOptions): Promise<BaseCollection<T>> {
        const values = await this.deleteRaw<T>(id, options);
        const data = new BaseCollection(this._connector, values._hid.toString(), values);
        return data;
    }
}