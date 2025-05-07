import { IListResponse, IListSort } from "herp-types";
import { FilterQuery } from "../../../adapters/MongoAdapter";

export { 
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