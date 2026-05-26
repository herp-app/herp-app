import { useEffect, useRef } from "react";
import Axios from "axios";
import { useAtomValue } from "jotai";
import { useQueryClient } from "@tanstack/react-query";
import { selectedTenantAtom } from "../../app/AppContext";

/** Mirrors the active tenant id into the X-Tenant header on every outgoing
 *  axios request, and invalidates content queries when the tenant changes so
 *  open lists re-fetch under the new scope. */
export default function TenantHeaderInterceptor() {
    const tenant = useAtomValue(selectedTenantAtom);
    const queryClient = useQueryClient();
    const tenantRef = useRef(tenant);
    tenantRef.current = tenant;

    // Single request interceptor for the lifetime of the component, reading
    // the latest tenant from the ref. Avoids re-registering on every change.
    useEffect(() => {
        const id = Axios.interceptors.request.use((config) => {
            if (tenantRef.current) {
                config.headers = config.headers ?? {};
                (config.headers as any)["X-Tenant"] = tenantRef.current;
            }
            return config;
        });
        return () => Axios.interceptors.request.eject(id);
    }, []);

    // Invalidate any /content/* query when the tenant changes — content is
    // tenant-scoped, configurations are not.
    const previousTenantRef = useRef<string | undefined>(tenant);
    useEffect(() => {
        if (previousTenantRef.current === tenant) return;
        previousTenantRef.current = tenant;
        queryClient.invalidateQueries({
            predicate: (q) => Array.isArray(q.queryKey)
                && typeof q.queryKey[0] === "string"
                && q.queryKey[0].startsWith("/content/"),
        });
    }, [tenant, queryClient]);

    return null;
}
