import type { IValues } from "./general.js";

export type FilterType<T> = {
    $in?: Array<T>,
    $eq?: T,
    $ne?: T,
    $regex?: T,
    /** Regex flags for `$regex` (e.g. `"i"`). The portable companion form
     *  `{ $regex, $options }` works in MongoDB AND in mingo-backed in-memory
     *  lists, unlike inline `(?i)` flags which JS RegExp rejects. */
    $options?: string,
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

export type IFilterFields<T extends IValuesFilter = IValuesFilter> = {
    [Property in keyof T]?: FilterType<T[Property]> | Array<IFilterFields<T>>;
};

export interface IFilter<T extends IValuesFilter = IValuesFilter> extends IValues {
    fields: IFilterFields<T>;
};


export interface IQuery {
    sort?: IListSort;
    skip?: number;
    limit?: number;
    filter?: IFilter;
    /** Free-text query, routed through the search engine (text only). */
    q?: string;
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
