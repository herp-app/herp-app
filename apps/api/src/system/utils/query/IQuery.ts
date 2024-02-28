import { FilterQuery } from "../../../adapters/MongoAdapter";

export interface IListResponse<T> {
    length: number;
    data: Array<T>;
}

export interface IListSort {
    [key: string]: 1 | -1;
}

export interface IListFilter extends FilterQuery {

}

export interface IQueryParameters {
    limit: number;
    skip: number;
    sort: IListSort;
    filter: IListFilter;
}