import type { QueryKey, QueryObserverResult, RefetchOptions, UseQueryOptions, UseQueryResult } from "@tanstack/react-query";
import type { ErrorResponse } from "./queryErrorNotification";
import type { IQuery, IValues } from "herp-types";
import { useNotificationDispatch } from "../components/notifications/NotificationContext";
import { useQuery } from "@tanstack/react-query";
import queryErrorNotification from "./queryErrorNotification";
import { useDataContext } from "../app/dataContext/DataContext";
import getFetchPathById from "./getFetchPathById";

/**
 * Fetches a list of content
 *
 * @export
 * @template R Response type of the configuration
 * @param {string} contentId The id of the content. E.q.: Content__system__users.627cd741d0872e395735d841 or just Content_system_roles
 */
export default function useContentById<R extends IValues = IValues>(contentId?: string, query?: Pick<IQuery, "populateLevel" | "populate">, options?: Omit<UseQueryOptions<R, ErrorResponse, R, QueryKey>, "queryKey">): UseQueryResult<R, ErrorResponse> {
    const notify = useNotificationDispatch();
    const {_hid: contextId} = useDataContext();
    let queryString: Array<string> = [];
    const [contentType] = contentId ? contentId?.split(".") : [undefined, undefined];
    const referenceType = contentType ? contentType.split("__") : undefined;
    
    if (referenceType && referenceType[0] === "Content" && referenceType.length === 3) {  
        queryString.push(`/content/${referenceType[1]}/${referenceType[2]}/${contentId}`);
        if (query && query.populateLevel) queryString.push("populateLevel=" + JSON.stringify(query.populateLevel));
        if (query && query.populate) {
            query.populate.forEach(p => {
                queryString.push("populate=" + p);
            })
        } 
    }

    if (referenceType?.length === 1) {
        queryString.push(`${getFetchPathById(referenceType[0])}/${contentId}`);
    }

    const queryState= useQuery<R, ErrorResponse>(queryString, {
        enabled: !!contentId,
        cacheTime: 1000 * 60 * 60,
        staleTime: 500,
        meta: {
            headers: {
                "HerpContextId": contextId,
            },
        },
        ...options,
    });

    if (queryState.error) {
        const notification = queryErrorNotification(queryState.error);
        notify({type: "NEW", notification});
    }

    const refetch: (options?: (RefetchOptions) | undefined) => Promise<QueryObserverResult<R, ErrorResponse>> = (options) => {
        if (!!contentId) {
            return queryState.refetch(options);
        }
        
        return new Promise(() => {
           
        });
    }

    return {...queryState, refetch};
}