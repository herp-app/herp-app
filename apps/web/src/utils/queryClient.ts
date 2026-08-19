import type { QueryFunctionContext } from '@tanstack/react-query';
import type { AxiosRequestHeaders } from "axios";
import { QueryClient } from '@tanstack/react-query';
import Axios from "axios";
import Config from '../Config';

const defaultQueryFn = async ({ queryKey, signal, meta }: QueryFunctionContext) => {
    if (!queryKey || (queryKey && queryKey.length === 0)) {
        throw new Error("No path is given");
    }
    const queryString = queryKey.slice(1, queryKey.length);
    const uri = `${queryKey[0]}${queryString.length > 0 ? "?" + queryString.join("&") : ""}`;

    const data = await Axios.get(
        `${Config.backend_uri}${uri}`,
        {
            signal,
            headers: meta?.headers ? meta.headers as AxiosRequestHeaders : undefined,
        }
    );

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
