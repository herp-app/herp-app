import { IValues } from "./general";

type FilterType<T> = {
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

interface IValuesFilter extends IValues {
    $text?: {
        $search: string;
        $language?: string;
    }
}

export type IFilter<T extends IValuesFilter = IValuesFilter> = {
    [Property in keyof T]?: FilterType<T[Property]>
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
