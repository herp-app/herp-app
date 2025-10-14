import { IValues } from "./general.js";

export type FilterType<T> = {
    $in?: Array<T>,
    $eq?: T,
    $ne?: T,
    $regex?: T,
    $gt?: T,
    $lt?: T,
    $gte?: T,
    $lte?: T,
    $exists?: boolean,
    $not?: FilterType<T>,
};

export interface IValuesFilter extends IValues {
    $text?: {
        $search: string;
        $language?: string;
    }
}

export interface IFilter<T extends IValuesFilter = IValuesFilter> extends IValues {
    fields: {[Property in keyof T]?: FilterType<T[Property]>};
};


export interface IQuery {
    sort?: IListSort;
    skip?: number;
    limit?: number;
    filter?: IFilter;
    populateLevel?: number;
    populate?: Array<string>;
};



export interface IListResponse<T> {
    length: number;
    data: Array<T>;
}

export interface IListSort {
    [key: string]: 1 | -1;
}
