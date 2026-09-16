import { IBulkDryRunResult, IBulkOperationRequest, IBulkOperationStartResponse, IListResponse, IValues, RestApiQueryString } from "herp-types";
import HerpConnect from "./HerpConnect.js";
import { getHidData } from "./utils.js";
import BaseCollection from "./sdk/BaseCollection.js";
import { CONTENT_HID_IN_TEXT, labelPopulatePaths, referenceLabel } from "./label/referenceLabel.js";

interface IEntityLabelConfig {
    defaultReferenceLabel?: string;
}

export default class HerpContent {

    /** Entity label templates by `bundle/entity`; configuration rarely changes within a process. */
    private _labelTemplates = new Map<string, Promise<string | undefined>>();

    constructor(private _connector: HerpConnect) {

    }

    /**
     * The label of a content document as the web shows it for a reference: the entity's
     * `defaultReferenceLabel` template, else title/label/name…, else the hid itself. For messages
     * and logs that name records — a hid is nothing a user should read.
     */
    public async getLabel(hid: string): Promise<string> {
        const { bundle, entity } = getHidData(hid);
        const template = await this._labelTemplate(bundle, entity);
        const populate = labelPopulatePaths(template);
        const record = await this.getRaw<IValues>(hid, populate.length ? { populate } : undefined);
        return referenceLabel(record, template);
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

    private _labelTemplate(bundle: string, entity: string): Promise<string | undefined> {
        const key = `${bundle}/${entity}`;
        let pending = this._labelTemplates.get(key);
        if (!pending) {
            pending = this._connector.rest.get<IEntityLabelConfig>(`/entities/${bundle}/${entity}`)
                .then((result) => result.data?.defaultReferenceLabel)
                .catch(() => undefined);
            this._labelTemplates.set(key, pending);
        }
        return pending;
    }

       /**
     * Get a List of Content
     */
    public async listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<T>> {
        const path = `/content/${bundle}/${entity}`;
        const result = await this._connector.rest.get<IListResponse<T>>(path, params);
        return result.data;
    }

    
    public async getRaw<T extends IValues>(id: string, querySettings?: RestApiQueryString): Promise<T> {
        const {bundle, entity} = getHidData(id);
        const path = `/content/${bundle}/${entity}/${id}`;
        const result = await this._connector.rest.get<T>(path, querySettings);
        return result.data;
    }

    public async createRaw<T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">): Promise<T> {
        const path = `/content/${bundle}/${entity}`;
        const result = await this._connector.rest.post<T>(path, content);

        return result.data;
    }

    public async updateRaw<T extends IValues>(id: string, content: Partial<T>): Promise<T> {
        const {bundle, entity} = getHidData(id);
        const path = `/content/${bundle}/${entity}/${id}`;
        const result = await this._connector.rest.put<T>(path, content);

        return result.data;
    }

    public async deleteRaw<T extends IValues>(id: string): Promise<T> {
        const {bundle, entity} = getHidData(id);
        const path = `/content/${bundle}/${entity}/${id}`;
        const result = await this._connector.rest.delete<T>(path);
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

    public async create<T extends IValues>(bundle: string, entity: string, content: Omit<T, "_hid">): Promise<BaseCollection<T>> {
        const values = await this.createRaw<T>(bundle, entity, content);
        const data = new BaseCollection(this._connector, values._hid.toString(), values);
        return data;
    }

    public async update<T extends IValues>(id: string, content: Partial<T>): Promise<BaseCollection<T>> {
        const values = await this.updateRaw<T>(id, content);
        const data = new BaseCollection(this._connector, values._hid.toString(), values);
        return data;
    }

    public async delete<T extends IValues>(id: string): Promise<BaseCollection<T>> {
        const values = await this.deleteRaw<T>(id);
        const data = new BaseCollection(this._connector, values._hid.toString(), values);
        return data;
    }
}