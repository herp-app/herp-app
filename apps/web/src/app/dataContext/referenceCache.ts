import type { IDataContextData, IValues } from "herp-types";
import { REFERENCE_CACHE_KEY } from "herp-context";
import { isHid, parseContentType, typeOfHidOrType } from "herp-types";
import { atom } from "jotai";
import getRestPath from "../../utils/getRestPath";

/**
 * @file The reference cache of the data context: records loaded for hids that a context path
 * follows (`{{context(formValues:/entity/fields)}}` with `entity` a hid). It is one Jotai atom per
 * session store (hid → loaded record). The records come from react-query (useReferenceLoader), so
 * a designer save or a refetch replaces them here too. A failed load is no entry, react-query
 * keeps that error. useDataContextResolver adds the records to the merged data under
 * REFERENCE_CACHE_KEY, where herp-context's walker reads them.
 */

/** hid → the loaded record of that hid. */
export type ReferenceCache = Record<string, IValues>;

/** The reference cache of the session store. */
export const referenceCacheAtom = atom<ReferenceCache>({});
referenceCacheAtom.debugLabel = "DataContext:referenceCache";

/** `cache` with `values` as the record of `hid`. The same cache when it already holds that record. */
export function withLoadedReference(cache: ReferenceCache, hid: string, values: IValues): ReferenceCache {
    return cache[hid] === values ? cache : { ...cache, [hid]: values };
}

/**
 * The path a record is loaded from by its hid, as useContentById builds it: a content record
 * from its content path, a config record from the path of its type, and a family member
 * (`Field__dateOnly`) from the path of its family (`/fields`). Undefined for a text and a type
 * without an endpoint.
 */
export function referenceLoadPath(hid: string): string | undefined {
    if (!isHid(hid)) return undefined;
    const type = typeOfHidOrType(hid);
    const content = parseContentType(type);
    if (content) return `/content/${content.bundle}/${content.entity}/${hid}`;
    const restPath = getRestPath(type);
    return restPath ? `${restPath}/${hid}` : undefined;
}

/** The hids of `hids` that have a load path, each once. */
export function loadableReferences(hids: readonly string[] | undefined): string[] {
    const out: string[] = [];
    for (const hid of hids ?? []) {
        if (out.includes(hid) || !referenceLoadPath(hid)) continue;
        out.push(hid);
    }
    return out;
}

/**
 * `data` with the loaded records under REFERENCE_CACHE_KEY. A references entry the chain itself
 * publishes wins per hid. Without loaded records `data` comes back as it is.
 */
export function withReferenceCache(data: IDataContextData, loaded: Record<string, IValues>): IDataContextData {
    if (Object.keys(loaded).length === 0) return data;
    const published = data[REFERENCE_CACHE_KEY];
    const values = { ...loaded, ...(published?.values ?? {}) } as unknown as IValues;
    return { ...data, [REFERENCE_CACHE_KEY]: { values, schema: published?.schema ?? {} } };
}
