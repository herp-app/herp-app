import { IBulkDryRunResult, IBulkOperationRequest, IBulkOperationStartResponse, IListResponse, IValues, RestApiQueryString } from "herp-types";
import HerpConnect from "./HerpConnect.js";
import { getHidData } from "./utils.js";
import BaseCollection from "./sdk/BaseCollection.js";

export default class HerpContent {


    constructor(private _connector: HerpConnect) {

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