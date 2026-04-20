import type { IFilter, IValues } from "herp-types";
import { Query } from "mingo";
import { useMemo } from "react";

export interface FilterEvaluator {
    /** Check if a single item matches the filter */
    matches: (data: IValues) => boolean;
    /** Filter an array and return matching items */
    find: <T extends IValues>(data: Array<T>) => Array<T>;
    /** The mingo Query instance (for advanced use) */
    query: Query | undefined;
}

/**
 * Client-side filter evaluator using mingo.
 * filter.fields is a native MongoDB query object -- passed directly to mingo without conversion.
 * Supports $and/$or natively.
 */
export function useFilterEvaluator(filter: IFilter | undefined): FilterEvaluator {
    const query = useMemo(() => {
        if (!filter?.fields || Object.keys(filter.fields).length === 0) return undefined;
        return new Query(filter.fields);
    }, [filter]);

    return useMemo(() => ({
        query,
        matches: (data: IValues) => {
            if (!query) return true;
            return query.find([data]).count() > 0;
        },
        find: <T extends IValues>(data: Array<T>) => {
            if (!query) return data;
            return query.find(data).all() as Array<T>;
        },
    }), [query]);
}
