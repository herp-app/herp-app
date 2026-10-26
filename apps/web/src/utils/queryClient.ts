import type { QueryFunctionContext } from '@tanstack/react-query';
import type { AxiosRequestHeaders } from "axios";
import type { QuietRequestConfig } from "./quietStatuses";
import { QueryClient } from '@tanstack/react-query';
import Axios from "axios";
import Config from '../Config';
import { quietStatusesOf } from "./quietStatuses";

/**
 * @file The app-wide react-query client and its default query function: a GET of the query key's
 * path, with the headers and quiet statuses the query names in its `meta`.
 */

const defaultQueryFn = async ({ queryKey, signal, meta }: QueryFunctionContext) => {
    if (!queryKey || (queryKey && queryKey.length === 0)) {
        throw new Error("No path is given");
    }
    const queryString = queryKey.slice(1, queryKey.length);
    const uri = `${queryKey[0]}${queryString.length > 0 ? "?" + queryString.join("&") : ""}`;

    // Quiet statuses ride on the request config: the system-log interceptor reads them there.
    const config: QuietRequestConfig = {
        signal,
        headers: meta?.headers ? meta.headers as AxiosRequestHeaders : undefined,
        quietStatuses: quietStatusesOf(meta),
    };
    const data = await Axios.get(`${Config.backend_uri}${uri}`, config);

    return data.data;
};

/**
 * The app-wide query cache. Lives in its own module (instead of inside
 * `Initializer`) so session teardown can reach it without pulling the whole
 * provider tree — and the import cycle that would come with it — into scope.
 */
export const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            queryFn: defaultQueryFn,
            refetchOnWindowFocus: false,
        },
    },
});
