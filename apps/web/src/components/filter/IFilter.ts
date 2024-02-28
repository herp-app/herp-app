import { IValues } from "../../app/IApp";

type FilterType<T> = {
    $in?: Array<T>,
    $eq?: T,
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