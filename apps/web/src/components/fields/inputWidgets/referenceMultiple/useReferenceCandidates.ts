import type { QueryKey, UseQueryOptions } from '@tanstack/react-query';
import type { IListResponse, IValues } from 'herp-types';
import type { ErrorResponse } from '../../../../utils/queryErrorNotification';
import type { AnyTypeSearchBody, ReferenceCandidate } from './referenceMultipleTargets';
import { useQueries, useQuery } from '@tanstack/react-query';
import { parseContentHid, typeOfHidOrType } from 'herp-types';
import Axios from 'axios';
import { useEffect, useMemo, useRef, useState } from 'react';
import Config from '../../../../Config';
import { useDataContextHid } from '../../../../app/dataContext/DataContext';
import getRestPath from '../../../../utils/getRestPath';
import { getHid } from '../../../../utils/helper';
import { isNotFoundError } from '../../../../utils/useContentById';
import { retryUnlessQuiet } from '../../../../utils/quietStatuses';
import useDebouncedValue from '../../../../utils/useDebouncedValue';
import { buildReferenceSearchFilter, deriveTypeSearchLabelFields, referenceSearchFields } from '../reference/referenceWidgetHelpers';
import { contentListQueryKey } from '../../../../utils/useContent';
import { derivePopulatePaths } from '../../../../utils/referenceTemplate';
import { labelTemplateFits, useReferenceEntities, useReferenceLabeller } from '../../../../utils/useReferenceLabel';
import { buildAnyTypeSearchBody, groupCandidatesByType } from './referenceMultipleTargets';

/**
 * @file `useReferenceCandidates`: the records a referenceMultiple picker offers. A field listing
 * its `references` lists each type through its list endpoint (one request per type, any number of
 * types) with a server-side label search; a field listing none accepts any content entity and
 * searches records across every search-enabled entity (`POST /content/search`), each hit read for
 * its label. The records are named by the widget's label override (`labelTemplate`), else by their own
 * label (`_label`), and the lists load with the references its pills walk. The search of a type
 * looks at the direct fields of the override, else of the type's default reference label.
 * The override is one for all types: a type it does not fit (it names none of the type's fields,
 * see labelTemplateFits) searches and names its records as if there were no override. The search
 * fields of a type are only fields its entity has.
 */

interface SearchHit {
    _hid: string;
    _type: string;
}

interface SearchResponse {
    hits?: SearchHit[];
}

/** Query key of the cross-entity record search (a POST, so not the default GET query function). */
export const ANY_TYPE_SEARCH_KEY = 'referenceMultiple:contentSearch';

export interface ReferenceCandidatesArgs {
    /** The types to list; ignored with `anyType`. */
    types: ReadonlyArray<string>;
    /** The field lists no types: search records of any content entity. */
    anyType: boolean;
    /** The raw search term (debounced here). */
    term: string;
    /** The widget's label override (`labelTemplate`) with pills of the referenced record. */
    labelTemplate?: string;
    /** False keeps every request off (e.g. a closed picker). */
    enabled: boolean;
}

export interface ReferenceCandidatesResult {
    /** The offered records, contiguous per type. */
    candidates: ReferenceCandidate[];
    loading: boolean;
    /** The debounced, trimmed term the requests ran with. */
    term: string;
}

/** The previous array while every element is the same (===): `useQueries` answers with fresh
 *  result objects every render, the data inside keeps its identity until it changes. */
function useStableItems<T>(items: T[]): T[] {
    const previous = useRef<T[]>(items);
    const same = previous.current.length === items.length && previous.current.every((item, index) => item === items[index]);
    if (!same) previous.current = items;
    return previous.current;
}

export default function useReferenceCandidates(args: ReferenceCandidatesArgs): ReferenceCandidatesResult {
    const { types, anyType, term, labelTemplate, enabled } = args;
    const contextId = useDataContextHid();
    const debouncedTerm = useDebouncedValue(term.trim(), 300);
    const headers = useMemo(() => ({ HerpContextId: contextId }), [contextId]);

    // ── Listed types: one list request per type ──────────────────────────
    // The term goes to the server as a `$regex` on the label field(s), resolved per type: the
    // direct fields of the widget's label override, else of the type's default reference label;
    // without any the field(s) are derived from that type's loaded items (latched per type, see
    // deriveTypeSearchLabelFields). The keys are those `useContent` uses, so the lists share its
    // cache. The lists load with the references the pills of the override walk.
    const [autoLabelFields, setAutoLabelFields] = useState<Record<string, string>>({});
    const listTypes = useStableItems(enabled && !anyType ? [...types] : []);
    const entities = useReferenceEntities(listTypes);
    const populate = useMemo(() => derivePopulatePaths(labelTemplate), [labelTemplate]);
    const templateFields = useMemo(() => {
        const out: Record<string, string | undefined> = {};
        for (const type of listTypes) {
            const { template: entityTemplate, fieldNames } = entities[type] ?? {};
            const widgetTemplate = labelTemplateFits(labelTemplate, fieldNames) ? labelTemplate : undefined;
            const fields = referenceSearchFields({ widgetTemplate, entityTemplate });
            // Only the fields the type has: a field it lacks would find none of its records.
            out[type] = fields && fieldNames
                ? fields.split(',').filter((name) => fieldNames.includes(name)).join(',') || undefined
                : fields;
        }
        return out;
    }, [listTypes, labelTemplate, entities]);
    const listQueries = useQueries({
        queries: listTypes.map((type): UseQueryOptions<IListResponse<IValues>, ErrorResponse, IListResponse<IValues>, QueryKey> => {
            const filter = buildReferenceSearchFilter({ term: debouncedTerm, searchFields: templateFields[type] ?? autoLabelFields[type] });
            // A type without a REST path has no list to ask for.
            const listPath = getRestPath(type);
            return {
                queryKey: contentListQueryKey(listPath, { filter, populate: populate.length > 0 ? populate : undefined }),
                enabled: listPath !== undefined,
                cacheTime: 1000 * 60 * 60,
                staleTime: 1000,
                meta: { headers },
            };
        }),
    });
    const listData = useStableItems(listQueries.map((query) => query.data?.data));
    const listResults = useMemo(
        () => listTypes.map((type, index) => ({ type, data: listData[index] })),
        [listTypes, listData],
    );

    // Derive each type's search field(s) from its unsearched page only, so a zero-hit search
    // (an empty page) cannot un-derive a type and oscillate its requests. A type whose label
    // template names fields keeps searching those.
    useEffect(() => {
        if (debouncedTerm) return;
        setAutoLabelFields((previous) => deriveTypeSearchLabelFields(previous, listResults));
    }, [debouncedTerm, listResults]);

    // ── Any content entity: one cross-entity search, then a read per hit ──
    const searchBody = useMemo<AnyTypeSearchBody | undefined>(
        () => (enabled && anyType ? buildAnyTypeSearchBody(debouncedTerm) : undefined),
        [enabled, anyType, debouncedTerm],
    );
    const search = useQuery<SearchHit[], ErrorResponse>([ANY_TYPE_SEARCH_KEY, searchBody], {
        enabled: !!searchBody,
        staleTime: 1000 * 30,
        queryFn: async ({ signal }) => {
            const response = await Axios.post<SearchResponse>(`${Config.backend_uri}/content/search`, searchBody, { signal, headers });
            return response.data?.hits ?? [];
        },
    });
    const hits = useMemo(() => (searchBody ? search.data ?? [] : []), [searchBody, search.data]);
    const hitQueries = useQueries({
        queries: hits.map((hit): UseQueryOptions<IValues, ErrorResponse, IValues, QueryKey> => {
            const ref = parseContentHid(hit._hid);
            return {
                // The key `useContentById` uses: a picked hit finds its record in the cache.
                queryKey: [`/content/${ref?.bundle}/${ref?.entity}/${hit._hid}`, ...populate.map((path) => `populate=${path}`)],
                enabled: !!ref,
                cacheTime: 1000 * 60 * 60,
                staleTime: 1000 * 60,
                // A hit deleted (or hidden) between index and read is left out, not retried.
                retry: (failureCount, error) => !isNotFoundError(error) && retryUnlessQuiet(failureCount, error),
                meta: { headers, quietStatuses: [403] },
            };
        }),
    });
    const hitData = useStableItems(hitQueries.map((query) => query.data));
    const labelOf = useReferenceLabeller(labelTemplate, listTypes);

    const candidates = useMemo<ReferenceCandidate[]>(() => {
        if (anyType) {
            const found: ReferenceCandidate[] = [];
            hits.forEach((hit, index) => {
                const content = hitData[index];
                if (!content) return;
                found.push({ value: hit._hid, name: labelOf(content) || hit._hid, type: typeOfHidOrType(hit._hid) });
            });
            return groupCandidatesByType(found);
        }
        const listed: ReferenceCandidate[] = [];
        for (const result of listResults) {
            for (const item of result.data ?? []) {
                const hid = getHid(item);
                if (hid) listed.push({ value: hid, name: labelOf(item), type: result.type });
            }
        }
        return groupCandidatesByType(listed);
    }, [anyType, hits, hitData, labelOf, listResults]);

    const pending = (query: { isLoading: boolean; fetchStatus: string }) => query.isLoading && query.fetchStatus !== 'idle';
    const loading = anyType
        ? (!!searchBody && search.isFetching) || hitQueries.some(pending)
        : listQueries.some(pending);

    return { candidates, loading, term: debouncedTerm };
}
