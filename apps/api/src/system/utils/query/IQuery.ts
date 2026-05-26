import type { IListResponse, IListSort } from "herp-types";
import type { FilterQuery } from "../../../adapters/MongoAdapter.js";

export type { 
    IListResponse,
    IListSort
};


export interface IListFilter extends FilterQuery {

}

export interface IQueryParameters {
    limit: number;
    skip: number;
    sort: IListSort;
    filter: IListFilter;
}