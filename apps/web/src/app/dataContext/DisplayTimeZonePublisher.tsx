import { useEffect } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { useQuery } from "@tanstack/react-query";
import Axios from "axios";
import Config from "../../Config";
import { userAtom } from "../../components/user/UserContext";
import type { ITenantTimeZone } from "../../utils/displayTimeZone";
import { infoTenantTimeZoneAtom, tenantTimeZonesAtom } from "../../utils/displayTimeZone";
import { QUIET_FORBIDDEN } from "../../utils/quietStatuses";
import { TENANT_LIST_PATH } from "../../utils/tenants";
import useContent from "../../utils/useContent";
import { selectedTenantAtom } from "../AppContext";

/**
 * @file Loads the tenant list for the display zone and writes it into tenantTimeZonesAtom. It is
 * mounted once in the Initializer, so desktop and mobile share it, and it is the only place that
 * asks for the tenant list for the zone. displayTimeZoneAtom picks the zone from the user and this
 * list by itself. The list is only asked for while a user is signed in. A role without read on
 * tenants gets a quiet 403. Then it asks /users/info for the selected tenant, which names the
 * tenant zone for every role, and writes it into infoTenantTimeZoneAtom.
 */

/** The part of the /users/info answer the tenant zone needs. */
interface IUserInfoTenantAnswer {
    tenant?: { _hid: string; timezone?: string };
}

/** The first part of the query key of the /users/info request for the tenant zone. */
const INFO_TENANT_KEY = "displayTimeZone:userInfoTenant";

/** Whether a request was answered with 403. */
function isForbidden(error: unknown): boolean {
    return (error as { response?: { status?: unknown } } | null | undefined)?.response?.status === 403;
}

export default function DisplayTimeZonePublisher() {
    const user = useAtomValue(userAtom);
    const selected = useAtomValue(selectedTenantAtom);
    const setTenants = useSetAtom(tenantTimeZonesAtom);
    const setInfoZone = useSetAtom(infoTenantTimeZoneAtom);

    // No path while signed out, so the query stays off and gives no data.
    const { data, error } = useContent<ITenantTimeZone>(user._hid ? TENANT_LIST_PATH : undefined, undefined, QUIET_FORBIDDEN);
    const tenants = data?.data;
    const forbidden = isForbidden(error);

    // The tenant is named in the header, so the api answers for the selected tenant. Without one
    // it answers for the default tenant, like every other request.
    const { data: info } = useQuery<IUserInfoTenantAnswer>(
        [INFO_TENANT_KEY, user._hid, selected ?? ""],
        async ({ signal }) => {
            const response = await Axios.get<IUserInfoTenantAnswer>(`${Config.backend_uri}/users/info`, {
                signal,
                headers: selected ? { "X-Tenant": selected } : undefined,
            });
            return response.data;
        },
        { enabled: !!user._hid && forbidden, staleTime: Infinity },
    );

    useEffect(() => {
        setTenants(tenants);
    }, [tenants, setTenants]);

    useEffect(() => {
        setInfoZone(info ? { requestedFor: selected, timezone: info.tenant?.timezone } : undefined);
    }, [info, selected, setInfoZone]);

    return null;
}
